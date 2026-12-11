<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        $this->create('workspace_workflows', function (Blueprint $table) {
            $table->id();
            $table->foreignId('workspace_id')->constrained('workspaces');
            $table->foreignId('team_id')->constrained('teams');
            $table->unsignedInteger('version');
            $table->string('name', 100);
            $table->foreignId('qa_team_id')->constrained('teams');
            $table->string('completion_rule', 20)->default('manual');
            $table->json('definition');
            $table->boolean('active')->default(true);
            $table->foreignId('created_by')->constrained('users');
            $table->timestamps();
            $table->unique(['team_id', 'version']);
            $table->index(['workspace_id', 'team_id', 'active']);
        });
        $this->create('workspace_task_workflows', function (Blueprint $table) {
            $table->foreignId('task_id')->primary()->constrained('task')->cascadeOnDelete();
            $table->foreignId('workflow_id')->constrained('workspace_workflows');
            $table->string('state', 40);
            $table->unsignedInteger('version')->default(0);
            $table->timestamps();
        });
        $this->create('workspace_task_reviews', function (Blueprint $table) {
            $table->id();
            $table->foreignId('task_id')->constrained('task')->cascadeOnDelete();
            $table->foreignId('qa_team_id')->constrained('teams');
            $table->foreignId('submitted_by')->constrained('users');
            $table->foreignId('reviewer_id')->nullable()->constrained('users');
            $table->unsignedInteger('round');
            $table->string('status', 20)->default('pending');
            $table->text('feedback')->nullable();
            $table->timestamps();
            $table->unique(['task_id', 'round']);
            $table->index(['qa_team_id', 'status', 'reviewer_id']);
        });
        $this->create('workspace_notification_preferences', function (Blueprint $table) {
            $table->foreignId('workspace_id')->constrained('workspaces');
            $table->foreignId('user_id')->constrained('users');
            $table->boolean('in_app')->default(true);
            $table->boolean('email')->default(true);
            $table->json('categories');
            $table->timestamps();
            $table->primary(['workspace_id', 'user_id']);
        });
        $this->create('workspace_notifications', function (Blueprint $table) {
            $table->id();
            $table->foreignId('workspace_id')->constrained('workspaces');
            $table->foreignId('event_id')->constrained('workspace_events');
            $table->foreignId('task_id')->nullable()->constrained('task')->nullOnDelete();
            $table->foreignId('recipient_id')->constrained('users');
            $table->string('channel', 12);
            $table->string('category', 20);
            $table->string('title', 180);
            $table->json('data');
            $table->string('delivery_status', 20)->default('pending');
            $table->unsignedTinyInteger('attempts')->default(0);
            $table->dateTime('available_at')->nullable();
            $table->dateTime('read_at')->nullable();
            $table->dateTime('sent_at')->nullable();
            $table->timestamps();
            $table->unique(['event_id', 'recipient_id', 'channel'], 'workspace_notice_dedup');
            $table->index(['recipient_id', 'channel', 'read_at']);
            $table->index(['channel', 'delivery_status', 'available_at'], 'workspace_notice_delivery');
        });
    }

    private function create(string $name, Closure $definition): void
    {
        // Additive DDL can be resumed after a hosting timeout. Existing tables are
        // never dropped or rebuilt; deployment schema verification checks their shape.
        if (Schema::hasTable($name)) {
            $blueprint = new Blueprint($name);
            $definition($blueprint);
            $expected = array_map(fn ($column) => $column->name, $blueprint->getColumns());
            $actual = Schema::getColumnListing($name);
            sort($expected); sort($actual);
            if ($expected !== $actual) throw new RuntimeException("Cannot resume QA migration: {$name} has an unexpected schema. Existing data was not changed.");
            return;
        }
        Schema::create($name, $definition);
    }

    public function down(): void
    {
        foreach (['workspace_notifications', 'workspace_notification_preferences', 'workspace_task_reviews', 'workspace_task_workflows', 'workspace_workflows'] as $name) Schema::dropIfExists($name);
    }
};
