<?php

use App\Http\Controllers\AppController;
use App\Http\Controllers\SocialAuthController;
use Illuminate\Support\Facades\Route;

/*
|--------------------------------------------------------------------------
| Web Routes
|--------------------------------------------------------------------------
|
| Here is where you can register web routes for your application. These
| routes are loaded by the RouteServiceProvider and all of them will
| be assigned to the "web" middleware group. Make something great!
|
*/

Route::get('/knowledge/connect/{provider}', [\App\Http\Controllers\CloudFilesController::class, 'connect'])
    ->where('provider', 'google|microsoft|box|dropbox')->middleware('throttle:20,1');
Route::get('/knowledge/callback/{provider}', [\App\Http\Controllers\CloudFilesController::class, 'callback'])
    ->where('provider', 'microsoft|box|dropbox')->middleware('throttle:20,1');
Route::get('/auth/social/providers', [SocialAuthController::class, 'providers']);
Route::get('/auth/social/{provider}/redirect', [SocialAuthController::class, 'redirect'])
    ->where('provider', 'google|facebook')->middleware('throttle:20,1');
Route::get('/auth/social/{provider}/callback', [SocialAuthController::class, 'callback'])
    ->where('provider', 'google|facebook')->middleware('throttle:20,1');

Route::get('/sitemap.xml', function () {
    $url = rtrim(config('app.frontend_base_url', config('app.url')), '/').'/';
    return response()->view('sitemap', ['url' => $url])->header('Content-Type', 'application/xml; charset=UTF-8');
});

Route::get('/{any}', [AppController::class, 'index'])->where('any', '.*');
