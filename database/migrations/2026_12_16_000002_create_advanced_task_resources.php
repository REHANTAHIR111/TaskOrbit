<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('task_details', function (Blueprint $table) {
            $table->foreignId('task_id')->primary()->constrained('task')->cascadeOnDelete();
            $table->json('attributes');
            $table->unsignedInteger('version')->default(1);
            $table->timestamps();
        });
        Schema::create('task_links', function (Blueprint $table) {
            $table->id();
            $table->foreignId('task_id')->constrained('task')->cascadeOnDelete();
            $table->foreignId('related_task_id')->constrained('task')->cascadeOnDelete();
            $table->string('type', 20);
            $table->unique(['task_id', 'related_task_id', 'type']);
            $table->index(['related_task_id', 'type']);
        });
        Schema::create('task_comments', function (Blueprint $table) {
            $table->id();
            $table->foreignId('task_id')->constrained('task')->cascadeOnDelete();
            $table->foreignId('actor_id')->constrained('users');
            $table->text('body');
            $table->timestamps();
            $table->softDeletes();
        });
        Schema::create('task_field_definitions', function (Blueprint $table) {
            $table->id();
            $table->unsignedBigInteger('workspace_id')->nullable()->index();
            $table->unsignedBigInteger('team_id')->nullable()->index();
            $table->foreignId('owner_id')->constrained('users');
            $table->string('name', 80);
            $table->string('type', 20);
            $table->json('options')->nullable();
            $table->boolean('required')->default(false);
            $table->unsignedInteger('version')->default(1);
            $table->timestamp('archived_at')->nullable();
            $table->timestamps();
        });
        Schema::create('task_templates', function (Blueprint $table) {
            $table->id();
            $table->unsignedBigInteger('workspace_id')->nullable()->index();
            $table->unsignedBigInteger('team_id')->nullable()->index();
            $table->foreignId('owner_id')->constrained('users');
            $table->string('name', 100);
            $table->json('definition');
            $table->unsignedInteger('version')->default(1);
            $table->timestamp('archived_at')->nullable();
            $table->timestamps();
        });
        Schema::create('task_request_forms', function (Blueprint $table) {
            $table->id();
            $table->foreignId('workspace_id')->constrained('workspaces');
            $table->foreignId('team_id')->constrained('teams');
            $table->foreignId('owner_id')->constrained('users');
            $table->string('name', 100);
            $table->string('public_token', 64)->unique();
            $table->boolean('public_enabled')->default(false);
            $table->json('definition');
            $table->unsignedInteger('version')->default(1);
            $table->timestamp('archived_at')->nullable();
            $table->timestamps();
        });
        Schema::create('task_form_submissions', function (Blueprint $table) {
            $table->id();
            $table->foreignId('form_id')->constrained('task_request_forms');
            $table->unsignedInteger('form_version');
            $table->json('definition_snapshot');
            $table->foreignId('submitted_by')->nullable()->constrained('users');
            $table->json('values');
            $table->string('status', 20)->default('pending');
            $table->foreignId('reviewed_by')->nullable()->constrained('users');
            $table->timestamp('reviewed_at')->nullable();
            $table->timestamps();
            $table->index(['form_id', 'status']);
        });
    }

    public function down(): void
    {
        foreach (['task_form_submissions', 'task_request_forms', 'task_templates', 'task_field_definitions', 'task_comments', 'task_links', 'task_details'] as $table) Schema::dropIfExists($table);
    }
};
