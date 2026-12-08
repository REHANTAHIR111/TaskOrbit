<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('workspace_task_assignments', function (Blueprint $table) {
            $table->foreignId('task_id')->primary()->constrained('task')->cascadeOnDelete();
            $table->foreignId('workspace_id')->constrained('workspaces');
            $table->foreignId('department_id')->constrained('departments');
            $table->foreignId('team_id')->constrained('teams');
            $table->foreignId('assignee_id')->constrained('users');
            $table->foreignId('created_by')->constrained('users');
            $table->unsignedInteger('estimated_minutes');
            $table->string('schedule_mode', 20);
            $table->string('timezone', 64);
            $table->timestamps();
            $table->index(['workspace_id', 'team_id', 'assignee_id'], 'workspace_task_scope_idx');
            $table->index(['assignee_id', 'task_id'], 'workspace_task_assignee_idx');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('workspace_task_assignments');
    }
};
