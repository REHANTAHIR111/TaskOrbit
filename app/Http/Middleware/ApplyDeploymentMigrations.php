<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Support\Facades\Artisan;
use Throwable;

/** Only a marker written through trusted deployment filesystem access can trigger this. */
class ApplyDeploymentMigrations
{
    public function handle($request, Closure $next)
    {
        $pending = storage_path('framework/taskorbit-deployment.json');
        if (!is_file($pending)) return $next($request);
        $unavailable = fn () => response()->json(['success' => false, 'message' => 'A database update is pending. Please try again shortly or contact the workspace administrator.'], 503)->header('Retry-After', '10');
        $lock = fopen(storage_path('framework/taskorbit-deploy-migrate.lock'), 'c');
        if (!$lock || !flock($lock, LOCK_EX | LOCK_NB)) {
            if ($lock) fclose($lock);
            return $unavailable();
        }
        try {
            if (!is_file($pending)) return $next($request);
            $data = filesize($pending) <= 4096 ? json_decode(file_get_contents($pending), true) : null;
            if (!is_array($data) || ($data['version'] ?? null) !== 1 || !is_string($data['release'] ?? null) || !preg_match('/^[a-f0-9]{32}$/D', $data['release'])) return $unavailable();
            $resultPath = storage_path('framework/taskorbit-deployment-result.json');
            $previous = is_file($resultPath) ? json_decode(file_get_contents($resultPath), true) : null;
            if (($previous['release'] ?? null) === $data['release']) {
                if (($previous['success'] ?? false) !== true) return $unavailable();
                unlink($pending);
                return $next($request);
            }
            try {
                if (Artisan::call('migrate', ['--force' => true, '--no-interaction' => true]) !== 0) throw new \RuntimeException('Deployment migrations failed; inspect the live Laravel log.');
                $success = true;
            } catch (Throwable $error) {
                report($error);
                $success = false;
            }
            $temporary = $resultPath.'.tmp';
            if (file_put_contents($temporary, json_encode(['release' => $data['release'], 'success' => $success, 'finished_at' => gmdate('c')], JSON_THROW_ON_ERROR), LOCK_EX) === false || !rename($temporary, $resultPath)) throw new \RuntimeException('Could not save deployment migration result.');
            if (!$success) return $unavailable();
            if (!unlink($pending)) throw new \RuntimeException('Could not clear deployment migration marker.');
        } finally {
            flock($lock, LOCK_UN);
            fclose($lock);
        }
        return $next($request);
    }
}
