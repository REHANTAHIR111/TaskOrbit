<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('workspace_custom_roles', function (Blueprint $table) {
            $table->id();
            $table->unsignedBigInteger('workspace_id')->index();
            $table->string('name', 80);
            $table->string('scope_type', 20);
            $table->json('permissions');
            $table->unsignedInteger('version')->default(1);
            $table->timestamp('archived_at')->nullable();
            $table->unsignedBigInteger('created_by');
            $table->timestamps();
            $table->unique(['workspace_id', 'name']);
        });
        Schema::create('workspace_custom_role_grants', function (Blueprint $table) {
            $table->id();
            $table->unsignedBigInteger('workspace_id')->index();
            $table->foreignId('role_id')->constrained('workspace_custom_roles');
            $table->unsignedBigInteger('user_id')->index();
            $table->unsignedBigInteger('scope_id');
            $table->unsignedBigInteger('granted_by');
            $table->timestamps();
            $table->unique(['role_id', 'user_id', 'scope_id']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('workspace_custom_role_grants');
        Schema::dropIfExists('workspace_custom_roles');
    }
};
