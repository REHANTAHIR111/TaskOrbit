<?php

namespace App\Console\Commands;

use Illuminate\Console\Command;
use Symfony\Component\Process\Process;

/** Process-only development settings: never rewrites .env or stored production configuration. */
class RealtimeLocal extends Command
{
    protected $signature = 'realtime:local {--port=8002 : Local application port} {--socket-port=8080 : Local WebSocket port}';
    protected $description = 'Run TaskOrbit and Reverb locally with matching ephemeral credentials';

    public function handle(): int
    {
        if (!app()->environment('local')) { $this->error('This launcher is restricted to APP_ENV=local.'); return self::FAILURE; }
        if (app()->configurationIsCached()) { $this->error('Local configuration is cached. Run php artisan config:clear before this development launcher.'); return self::FAILURE; }
        $port = filter_var($this->option('port'), FILTER_VALIDATE_INT, ['options' => ['min_range' => 1024, 'max_range' => 65535]]);
        $socket = filter_var($this->option('socket-port'), FILTER_VALIDATE_INT, ['options' => ['min_range' => 1024, 'max_range' => 65535]]);
        if (!$port || !$socket || $port === $socket) { $this->error('Choose two different ports between 1024 and 65535.'); return self::FAILURE; }
        foreach ([$port, $socket] as $number) {
            $probe = @stream_socket_server('tcp://127.0.0.1:'.$number, $code, $message);
            if (!$probe) { $this->error('Port '.$number.' is already in use. Choose another port; no existing process was stopped.'); return self::FAILURE; }
            fclose($probe);
        }
        $env = ['BROADCAST_CONNECTION' => 'reverb', 'BROADCAST_DRIVER' => 'reverb', 'REVERB_APP_ID' => 'taskorbit-local',
            'REVERB_APP_KEY' => bin2hex(random_bytes(16)), 'REVERB_APP_SECRET' => bin2hex(random_bytes(32)),
            'REVERB_HOST' => '127.0.0.1', 'REVERB_PORT' => (string) $socket, 'REVERB_SCHEME' => 'http',
            'APP_URL' => 'http://127.0.0.1:'.$port, 'FRONTEND_BASE_URL' => 'http://127.0.0.1:'.$port];
        $processes = [new Process([PHP_BINARY, 'artisan', 'reverb:start', '--host=127.0.0.1', '--port='.$socket], base_path(), $env),
            new Process([PHP_BINARY, 'artisan', 'serve', '--host=127.0.0.1', '--port='.$port, '--tries=1', '--no-reload'], base_path(), $env)];
        $this->info('TaskOrbit realtime: http://127.0.0.1:'.$port.' — stop with Ctrl+C. Environment files remain unchanged.');
        try {
            foreach ($processes as $process) { $process->setTimeout(null); $process->start(); }
            while ($processes[0]->isRunning() && $processes[1]->isRunning()) { usleep(200000); }
            foreach ($processes as $process) if (!$process->isRunning() && !$process->isSuccessful()) $this->error($process->getErrorOutput() ?: 'A local server stopped unexpectedly.');
            return self::FAILURE;
        } finally { foreach ($processes as $process) if ($process->isRunning()) $process->stop(2); }
    }
}
