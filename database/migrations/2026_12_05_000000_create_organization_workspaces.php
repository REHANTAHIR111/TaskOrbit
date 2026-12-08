<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        $this->createTable('workspaces', ['id', 'name', 'created_at', 'updated_at'], function (Blueprint $table) {
            $table->id();
            $table->string('name', 100);
            $table->timestamps();
        });
        $this->createTable('workspace_memberships', ['workspace_id', 'user_id', 'role', 'status', 'created_at', 'updated_at'], function (Blueprint $table) {
            $table->foreignId('workspace_id')->constrained('workspaces');
            $table->foreignId('user_id')->constrained('users');
            $table->string('role', 20);
            $table->string('status', 20);
            $table->timestamps();
            $table->primary(['workspace_id', 'user_id']);
            $table->index(['user_id', 'status']);
        });
        $this->createTable('departments', ['id', 'workspace_id', 'name'], function (Blueprint $table) {
            $table->id();
            $table->foreignId('workspace_id')->constrained('workspaces');
            $table->string('name', 100);
            $table->unique(['workspace_id', 'name']);
        });
        $this->createTable('teams', ['id', 'department_id', 'name', 'is_qa'], function (Blueprint $table) {
            $table->id();
            $table->foreignId('department_id')->constrained('departments');
            $table->string('name', 100);
            $table->boolean('is_qa')->default(false);
            $table->unique(['department_id', 'name']);
        });
        foreach (['department' => 'departments', 'team' => 'teams'] as $scope => $resource) {
            $this->createTable("{$scope}_memberships", ["{$scope}_id", 'user_id', 'role'], function (Blueprint $table) use ($scope, $resource) {
                $column = "{$scope}_id";
                $table->foreignId($column)->constrained($resource);
                $table->foreignId('user_id')->constrained('users');
                $table->string('role', 20);
                $table->primary([$column, 'user_id']);
            });
        }
        $this->createTable('workspace_invitations', ['id', 'workspace_id', 'token_hash', 'expires_at', 'used_at', 'used_by', 'created_at'], function (Blueprint $table) {
            $table->id();
            $table->foreignId('workspace_id')->constrained('workspaces');
            $table->char('token_hash', 64)->unique();
            $table->dateTime('expires_at');
            $table->dateTime('used_at')->nullable();
            $table->foreignId('used_by')->nullable()->constrained('users');
            $table->dateTime('created_at');
        });
        $this->createTable('workspace_events', ['id', 'workspace_id', 'actor_id', 'action', 'details', 'created_at'], function (Blueprint $table) {
            $table->id();
            $table->foreignId('workspace_id')->constrained('workspaces');
            $table->foreignId('actor_id')->constrained('users');
            $table->string('action', 50);
            $table->json('details');
            $table->dateTime('created_at');
            $table->index(['workspace_id', 'id']);
        });
    }

    private function createTable(string $name, array $columns, callable $definition): void
    {
        if (Schema::hasTable($name)) {
            $existing = Schema::getColumnListing($name);
            sort($existing);
            sort($columns);
            if ($existing !== $columns) {
                throw new RuntimeException("Cannot resume workspace migration: {$name} has unexpected columns.");
            }
            return;
        }

        Schema::create($name, $definition);
    }

    public function down(): void
    {
        foreach (['workspace_events', 'workspace_invitations', 'team_memberships', 'department_memberships', 'teams', 'departments', 'workspace_memberships', 'workspaces'] as $table) {
            Schema::dropIfExists($table);
        }
    }
};
