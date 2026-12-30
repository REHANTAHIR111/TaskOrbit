<?php

namespace App\Services;

use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;
use Symfony\Component\HttpKernel\Exception\HttpExceptionInterface;

class WorkspaceNotificationService
{
    public const CATEGORIES = ['assignment', 'updates', 'workflow', 'deadlines'];

    public function installed(): bool
    {
        return Schema::hasTable('workspace_notifications') && Schema::hasTable('workspace_notification_preferences');
    }

    public function visible(int $workspace, int $task, int $recipient): bool
    {
        try {
            app(TaskDetails::class)->authorize($task, $recipient);
            return true;
        } catch (HttpExceptionInterface|\Illuminate\Database\Eloquent\ModelNotFoundException $exception) {
            return false;
        }
    }

    public function event(int $workspace, ?int $actor, int $task, string $action, array $details, string $category = 'updates'): int
    {
        return DB::transaction(function () use ($workspace, $actor, $task, $action, $details, $category) {
            $details['task_id'] = $task;
            $event = DB::table('workspace_events')->insertGetId(['workspace_id' => $workspace, 'actor_id' => $actor, 'action' => $action, 'details' => json_encode($details, JSON_THROW_ON_ERROR), 'created_at' => now()]);
            $this->notify($event, $workspace, $actor, $task, $action, $details, $category);
            app(RealtimeUpdates::class)->publish(DB::table('workspace_memberships')->where('workspace_id', $workspace)->where('status', 'active')->pluck('user_id')->all());
            return $event;
        });
    }

    public function notify(int $event, int $workspace, ?int $actor, int $task, string $action, array $details, string $category): void
    {
        if (!$this->installed()) return;
        $assignment = DB::table('workspace_task_assignments')->where('workspace_id', $workspace)->where('task_id', $task)->first();
        $record = DB::table('task')->where('id', $task)->whereNull('deleted_at')->first();
        if (!$assignment || !$record) return;
        $taskPreferences = app(TaskDetails::class)->attributes($task)['notifications'] ?? [];
        if (array_key_exists($category, $taskPreferences) && !$taskPreferences[$category]) return;
        $recipients = [(int) $assignment->assignee_id, (int) $assignment->created_by];
        $recipients = array_merge($recipients, DB::table('team_memberships')->where('team_id', $assignment->team_id)->where('role', 'lead')->pluck('user_id')->all(), DB::table('department_memberships')->where('department_id', $assignment->department_id)->where('role', 'manager')->pluck('user_id')->all());
        if (Schema::hasTable('task_followers')) $recipients = array_merge($recipients, DB::table('task_followers')->where('task_id', $task)->pluck('user_id')->all());
        $mentions = array_map('intval', $details['mentions'] ?? []);
        $recipients = array_merge($recipients, $mentions);
        $review = Schema::hasTable('workspace_task_reviews') ? DB::table('workspace_task_reviews')->where('task_id', $task)->orderByDesc('round')->first() : null;
        if ($review && $category === 'workflow') {
            if ($review->reviewer_id) $recipients[] = (int) $review->reviewer_id;
            $qaDepartment = DB::table('teams')->where('id', $review->qa_team_id)->value('department_id');
            $recipients = array_merge($recipients, DB::table('team_memberships')->where('team_id', $review->qa_team_id)->where('role', 'lead')->pluck('user_id')->all(), DB::table('department_memberships')->where('department_id', $qaDepartment)->where('role', 'manager')->pluck('user_id')->all(), DB::table('workspace_memberships')->where('workspace_id', $workspace)->where('status', 'active')->whereIn('role', ['owner', 'admin'])->pluck('user_id')->all());
        }
        $actorProfile = $actor ? DB::table('users')->where('id', $actor)->first(Schema::hasColumn('users', 'avatar_url') ? ['first_name', 'last_name', 'avatar_url'] : ['first_name', 'last_name']) : null;
        foreach (array_unique(array_map('intval', $recipients)) as $recipient) {
            if ($recipient === $actor || !$this->visible($workspace, $task, $recipient)) continue;
            if (AccountAbsence::paused((int) $recipient)) continue;
            $followerMode = Schema::hasTable('task_followers') && Schema::hasColumn('task_followers', 'digest_mode')
                ? DB::table('task_followers')->where('task_id', $task)->where('user_id', $recipient)->value('digest_mode') : null;
            $preference = DB::table('workspace_notification_preferences')->where('workspace_id', $workspace)->where('user_id', $recipient)->first();
            $categories = $preference ? json_decode($preference->categories, true, 512, JSON_THROW_ON_ERROR) : array_fill_keys(self::CATEGORIES, true);
            if (!($categories[$category] ?? true)) continue;
            $title = mb_substr(in_array($recipient, $mentions, true) ? 'Mentioned you: '.$record->task_name : ucfirst(str_replace('_', ' ', $action)).': '.$record->task_name, 0, 180);
            $link = '/workspaces?section=qa&workspace='.$workspace.'&task='.$task;
            foreach (['in_app', 'email'] as $channel) {
                if ($preference && !$preference->{$channel}) continue;
                if ($category === 'deadlines' && in_array($action, ['task_due_today', 'task_overdue'], true)) {
                    $alertKey = $action === 'task_overdue' ? 'deadline_expired_' : 'deadline_upcoming_';
                    if (!($categories[$alertKey.$channel] ?? true)) continue;
                }
                $queuedChannel = $channel === 'email' && $category === 'updates' && $followerMode === 'daily' && !in_array($recipient, $mentions, true) ? 'digest' : $channel;
                DB::table('workspace_notifications')->insertOrIgnore(['workspace_id' => $workspace, 'event_id' => $event, 'task_id' => $task, 'recipient_id' => $recipient, 'channel' => $queuedChannel, 'category' => $category, 'title' => $title, 'data' => json_encode(['task_name' => $record->task_name, 'action' => $action, 'actor_id' => $actor, 'actor_name' => trim(($actorProfile->first_name ?? '').' '.($actorProfile->last_name ?? '')), 'actor_avatar' => $actorProfile->avatar_url ?? null, 'link' => $link, 'changes' => $details], JSON_THROW_ON_ERROR), 'delivery_status' => $channel === 'in_app' ? 'ready' : 'pending', 'attempts' => 0, 'available_at' => $queuedChannel === 'digest' ? now()->addDay() : now(), 'created_at' => now(), 'updated_at' => now()]);
            }
        }
    }
    /** Deliver committed messages without starting a console application in an HTTP request. */
    public function deliverEmails(int $limit = 100): array
    {
        $transport = Mail::mailer()->getSymfonyTransport();
        if ($transport instanceof \Symfony\Component\Mailer\Transport\Smtp\SmtpTransport && method_exists($transport->getStream(), 'setTimeout')) $transport->getStream()->setTimeout(8);
        $limit = max(1, min(500, $limit));
        $sent = 0; $retry = 0; $skipped = 0;
        for ($index = 0; $index < $limit; $index++) {
            $row = DB::transaction(function () {
                $row = DB::table('workspace_notifications')->where('channel', 'email')->whereIn('delivery_status', ['pending', 'processing'])->where('available_at', '<=', now())->orderBy('id')->lockForUpdate()->first();
                if (!$row) return null;
                DB::table('workspace_notifications')->where('id', $row->id)->update(['delivery_status' => 'processing', 'attempts' => (int) $row->attempts + 1, 'available_at' => now()->addMinutes(5), 'updated_at' => now()]);
                $row->attempts++;
                return $row;
            });
            if (!$row) break;
            $preference = DB::table('workspace_notification_preferences')->where('workspace_id', $row->workspace_id)->where('user_id', $row->recipient_id)->first();
            $categories = $preference ? json_decode($preference->categories, true, 512, JSON_THROW_ON_ERROR) : [];
            $payload = json_decode($row->data, true) ?: [];
            $action = $payload['action'] ?? '';
            $deadlineEmailSetting = match ($action) {
                'task_due_soon', 'task_due_today' => 'deadline_upcoming_email',
                'task_overdue' => 'deadline_expired_email',
                'task_end_soon' => 'task_end_email',
                default => null,
            };
            if (!$row->task_id || !$this->visible($row->workspace_id, $row->task_id, $row->recipient_id) || ($preference && (!$preference->email || !($categories[$row->category] ?? true))) || ($deadlineEmailSetting && !($categories[$deadlineEmailSetting] ?? true))) {
                DB::table('workspace_notifications')->where('id', $row->id)->update(['delivery_status' => 'cancelled', 'updated_at' => now()]);
                $skipped++; continue;
            }
            $email = DB::table('users')->where('id', $row->recipient_id)->value('email');
            if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
                DB::table('workspace_notifications')->where('id', $row->id)->update(['delivery_status' => 'failed', 'updated_at' => now()]);
                $skipped++; continue;
            }
            $data = json_decode($row->data, true, 512, JSON_THROW_ON_ERROR);
            $frontend = rtrim(config('app.frontend_base_url', config('app.url')), '/');
            $feedback = $data['changes']['feedback'] ?? null;
            $feedback = is_scalar($feedback) ? (string) $feedback : null;
            try {
                Mail::send('emails.task-update', ['title' => $row->title, 'feedback' => $feedback, 'url' => $frontend.$data['link']], fn ($mail) => $mail->to($email)->subject($row->title));
                DB::table('workspace_notifications')->where('id', $row->id)->update(['delivery_status' => 'sent', 'sent_at' => now(), 'updated_at' => now()]);
                $sent++;
            } catch (\Throwable $error) {
                DB::table('workspace_notifications')->where('id', $row->id)->update(['delivery_status' => $row->attempts >= 5 ? 'failed' : 'pending', 'available_at' => now()->addMinutes(min(60, 2 ** $row->attempts)), 'updated_at' => now()]);
                Log::warning('Workspace notification email delivery failed.', ['notification_id' => $row->id, 'exception' => get_class($error)]);
                $retry++;
            }
        }
        return ['sent' => $sent, 'retry' => $retry, 'skipped' => $skipped];
    }

    /** Send one batch per follower after its oldest update has waited 24 hours. */
    public function deliverDigests(int $limit = 50): array
    {
        if (!Schema::hasTable('task_followers') || !Schema::hasColumn('task_followers', 'digest_mode')) return ['sent' => 0, 'retry' => 0, 'skipped' => 0];
        $sent = 0; $retry = 0; $skipped = 0;
        for ($index = 0; $index < max(1, min(100, $limit)); $index++) {
            $rows = DB::transaction(function () {
                $first = DB::table('workspace_notifications')->where('channel', 'digest')->whereIn('delivery_status', ['pending', 'processing'])
                    ->where('available_at', '<=', now())->orderBy('id')->lockForUpdate()->first();
                if (!$first) return collect();
                $rows = DB::table('workspace_notifications')->where('channel', 'digest')->where('recipient_id', $first->recipient_id)
                    ->where(fn ($query) => $query->where('delivery_status', 'pending')->orWhere(fn ($stale) => $stale->where('delivery_status', 'processing')->where('available_at', '<=', now())))
                    ->orderBy('id')->limit(100)->lockForUpdate()->get();
                DB::table('workspace_notifications')->whereIn('id', $rows->pluck('id'))->update(['delivery_status' => 'processing', 'attempts' => DB::raw('attempts + 1'), 'available_at' => now()->addMinutes(5), 'updated_at' => now()]);
                return $rows;
            });
            if ($rows->isEmpty()) break;
            $valid = []; $items = [];
            foreach ($rows as $row) {
                $preference = DB::table('workspace_notification_preferences')->where('workspace_id', $row->workspace_id)->where('user_id', $row->recipient_id)->first();
                $categories = $preference ? json_decode($preference->categories, true) ?: [] : [];
                $allowed = $row->task_id && $this->visible((int) $row->workspace_id, (int) $row->task_id, (int) $row->recipient_id)
                    && DB::table('task_followers')->where('task_id', $row->task_id)->where('user_id', $row->recipient_id)->where('digest_mode', 'daily')->exists()
                    && (!$preference || ($preference->email && ($categories[$row->category] ?? true)));
                if (!$allowed) { DB::table('workspace_notifications')->where('id', $row->id)->update(['delivery_status' => 'cancelled', 'updated_at' => now()]); $skipped++; continue; }
                $data = json_decode($row->data, true) ?: [];
                $valid[] = $row;
                $items[] = ['title' => $row->title, 'url' => rtrim(config('app.frontend_base_url', config('app.url')), '/').($data['link'] ?? '/workspaces')];
            }
            if (!$valid) continue;
            $ids = array_map(fn ($row) => $row->id, $valid);
            $email = DB::table('users')->where('id', $valid[0]->recipient_id)->value('email');
            if (!filter_var($email, FILTER_VALIDATE_EMAIL)) { DB::table('workspace_notifications')->whereIn('id', $ids)->update(['delivery_status' => 'failed', 'updated_at' => now()]); $skipped += count($ids); continue; }
            try {
                Mail::send('emails.task-digest', ['items' => $items], fn ($mail) => $mail->to($email)->subject('Your TaskOrbit task updates'));
                DB::table('workspace_notifications')->whereIn('id', $ids)->update(['delivery_status' => 'sent', 'sent_at' => now(), 'updated_at' => now()]);
                $sent++;
            } catch (\Throwable $error) {
                foreach ($valid as $row) DB::table('workspace_notifications')->where('id', $row->id)->update(['delivery_status' => $row->attempts + 1 >= 5 ? 'failed' : 'pending', 'available_at' => now()->addMinutes(min(60, 2 ** ($row->attempts + 1))), 'updated_at' => now()]);
                Log::warning('Task digest delivery failed.', ['recipient_id' => $valid[0]->recipient_id, 'exception' => get_class($error)]);
                $retry++;
            }
        }
        return compact('sent', 'retry', 'skipped');
    }
}
