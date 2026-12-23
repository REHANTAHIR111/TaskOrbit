<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration {
    public function up(): void
    {
        if (!Schema::hasTable('workspace_personal_reminders')) Schema::create('workspace_personal_reminders', function (Blueprint $table) {
            $table->id();
            $table->foreignId('task_id')->constrained('task')->cascadeOnDelete();
            $table->foreignId('recipient_id')->constrained('users')->cascadeOnDelete();
            $table->string('kind', 20);
            $table->dateTime('target_at');
            $table->foreignId('event_id')->nullable()->constrained('workspace_events');
            $table->timestamps();
            $table->unique(['task_id', 'recipient_id', 'kind', 'target_at'], 'workspace_personal_reminder_once');
        });
    }
    public function down(): void { Schema::dropIfExists('workspace_personal_reminders'); }
};
