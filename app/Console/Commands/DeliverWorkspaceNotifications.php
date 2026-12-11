<?php

namespace App\Console\Commands;

use App\Services\WorkspaceNotificationService;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;

class DeliverWorkspaceNotifications extends Command
{
    protected $signature = 'workspace:deliver-notifications {--limit=100 : Maximum committed outbox messages per run}';
    protected $description = 'Deliver committed workspace notification emails with visibility checks and retry leases';

    public function handle(WorkspaceNotificationService $service): int
    {
        if (!$service->installed()) { $this->error('Apply the Phase 3 migration before running notification delivery.'); return self::FAILURE; }
        $transport = Mail::mailer()->getSymfonyTransport();
        if ($transport instanceof \Symfony\Component\Mailer\Transport\Smtp\SmtpTransport && method_exists($transport->getStream(), 'setTimeout')) $transport->getStream()->setTimeout(8);
        $limit = max(1, min(500, (int) $this->option('limit')));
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
            if (!$row->task_id || !$service->visible($row->workspace_id, $row->task_id, $row->recipient_id) || ($preference && (!$preference->email || !($categories[$row->category] ?? true)))) {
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
            $message = $row->title."\n\n".($feedback ? "Feedback:\n".$feedback."\n\n" : '').'Open TaskOrbit: '.$frontend.$data['link'];
            try {
                Mail::raw($message, fn ($mail) => $mail->to($email)->subject($row->title));
                DB::table('workspace_notifications')->where('id', $row->id)->update(['delivery_status' => 'sent', 'sent_at' => now(), 'updated_at' => now()]);
                $sent++;
            } catch (\Throwable $error) {
                DB::table('workspace_notifications')->where('id', $row->id)->update(['delivery_status' => $row->attempts >= 5 ? 'failed' : 'pending', 'available_at' => now()->addMinutes(min(60, 2 ** $row->attempts)), 'updated_at' => now()]);
                Log::warning('Workspace notification email delivery failed.', ['notification_id' => $row->id, 'exception' => get_class($error)]);
                $retry++;
            }
        }
        $this->info("Delivered {$sent}; retry/failed {$retry}; skipped {$skipped}.");
        return $retry ? self::FAILURE : self::SUCCESS;
    }
}
