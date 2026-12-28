<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('task_comments', function (Blueprint $table) {
            $table->foreignId('parent_id')->nullable()->after('task_id')->constrained('task_comments')->nullOnDelete();
            $table->index(['task_id', 'parent_id', 'created_at']);
        });
        Schema::create('task_followers', function (Blueprint $table) {
            $table->foreignId('task_id')->constrained('task')->cascadeOnDelete();
            $table->foreignId('user_id')->constrained('users')->cascadeOnDelete();
            $table->timestamp('created_at')->useCurrent();
            $table->primary(['task_id', 'user_id']);
            $table->index('user_id');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('task_followers');
        Schema::table('task_comments', function (Blueprint $table) {
            $table->dropForeign(['parent_id']);
            $table->dropIndex(['task_id', 'parent_id', 'created_at']);
            $table->dropColumn('parent_id');
        });
    }
};
