<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration {
    public function up(): void
    {
        Schema::table('task_attachments', function (Blueprint $table) {
            $table->unsignedBigInteger('version_group_id')->nullable()->after('id');
            $table->unsignedInteger('version_number')->default(1)->after('version_group_id');
            $table->boolean('is_current')->default(true)->after('version_number');
            $table->index(['task_id', 'version_group_id', 'version_number'], 'task_attachment_versions_lookup');
        });
    }

    public function down(): void
    {
        Schema::table('task_attachments', function (Blueprint $table) {
            $table->dropIndex('task_attachment_versions_lookup');
            $table->dropColumn(['version_group_id', 'version_number', 'is_current']);
        });
    }
};
