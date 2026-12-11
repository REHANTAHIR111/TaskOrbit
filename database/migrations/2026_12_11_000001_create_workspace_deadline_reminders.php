<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (!Schema::hasTable('workspace_scheduler_heartbeats')) Schema::create('workspace_scheduler_heartbeats', function (Blueprint $table) {
            $table->string('runner', 64)->primary();
            $table->dateTime('last_tick');
            $table->dateTime('verified_at')->nullable();
        });
        if (!Schema::hasTable('workspace_task_reminders')) Schema::create('workspace_task_reminders', function (Blueprint $table) {
            $table->foreignId('task_id')->constrained('task')->cascadeOnDelete();
            $table->string('kind', 16);
            $table->date('due_date');
            $table->foreignId('event_id')->nullable()->constrained('workspace_events');
            $table->dateTime('created_at');
            $table->primary(['task_id', 'kind', 'due_date']);
        });
        // System jobs must not impersonate the task creator or assignee.
        $actor = collect(Schema::getColumns('workspace_events'))->firstWhere('name', 'actor_id');
        if (!$actor['nullable']) Schema::table('workspace_events', fn (Blueprint $table) => $table->unsignedBigInteger('actor_id')->nullable()->change());
    }

    public function down(): void
    {
        if (DB::table('workspace_events')->whereNull('actor_id')->exists()) throw new RuntimeException('System audit events must be retained; use a reviewed non-destructive rollback.');
        Schema::dropIfExists('workspace_task_reminders');
        Schema::dropIfExists('workspace_scheduler_heartbeats');
        Schema::table('workspace_events', fn (Blueprint $table) => $table->unsignedBigInteger('actor_id')->nullable(false)->change());
    }
};
