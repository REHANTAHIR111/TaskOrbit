<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('team_schedule_policies', function (Blueprint $table) {
            $table->id();
            $table->foreignId('workspace_id')->constrained('workspaces');
            $table->foreignId('department_id')->nullable()->constrained('departments');
            $table->foreignId('team_id')->nullable()->constrained('teams');
            $table->json('settings');
            $table->timestamps();
            $table->index(['workspace_id', 'department_id', 'team_id'], 'team_policy_scope_idx');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('team_schedule_policies');
    }
};
