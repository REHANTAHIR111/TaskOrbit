<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('task_saved_views', function (Blueprint $table) {
            $table->id();
            $table->foreignId('owner_id')->constrained('users')->cascadeOnDelete();
            $table->foreignId('workspace_id')->nullable()->constrained('workspaces')->cascadeOnDelete();
            $table->foreignId('team_id')->nullable()->constrained('teams')->cascadeOnDelete();
            $table->string('name', 80);
            $table->string('visibility', 12)->default('personal');
            $table->json('definition');
            $table->unsignedInteger('version')->default(1);
            $table->timestamps();
            $table->index(['workspace_id', 'team_id', 'visibility']);
            $table->index(['owner_id', 'workspace_id', 'team_id']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('task_saved_views');
    }
};
