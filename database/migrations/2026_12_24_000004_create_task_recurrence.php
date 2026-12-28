<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration {
    public function up(): void
    {
        Schema::create('task_recurrence_rules', function (Blueprint $table) {
            $table->foreignId('task_id')->primary()->constrained('task')->cascadeOnDelete();
            $table->foreignId('actor_id')->constrained('users');
            $table->foreignId('workspace_id')->nullable()->constrained('workspaces')->cascadeOnDelete();
            $table->foreignId('team_id')->nullable()->constrained('teams')->cascadeOnDelete();
            $table->string('timezone', 100);
            $table->string('frequency', 16);
            $table->unsignedSmallInteger('interval');
            $table->json('weekdays')->nullable();
            $table->date('starts_on');
            $table->date('ends_on')->nullable();
            $table->unsignedSmallInteger('window_days')->default(7);
            $table->unsignedInteger('max_occurrences')->nullable();
            $table->unsignedInteger('generated_count')->default(0);
            $table->date('next_on')->nullable();
            $table->string('status', 16)->default('active');
            $table->string('last_error', 500)->nullable();
            $table->timestamps();
            $table->index(['status', 'next_on']);
        });
        Schema::create('task_recurrence_occurrences', function (Blueprint $table) {
            $table->id();
            $table->foreignId('source_task_id')->constrained('task')->cascadeOnDelete();
            $table->date('occurrence_on');
            $table->foreignId('created_task_id')->nullable()->constrained('task')->nullOnDelete();
            $table->string('status', 16);
            $table->timestamps();
            $table->unique(['source_task_id', 'occurrence_on'], 'task_recurrence_once_per_day');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('task_recurrence_occurrences');
        Schema::dropIfExists('task_recurrence_rules');
    }
};
