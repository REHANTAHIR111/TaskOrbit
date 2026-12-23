@extends('emails.layout')
@section('content')
<h1 style="margin:0 0 12px;font-size:25px;line-height:1.25;letter-spacing:-.5px">Your first workspace is ready</h1>
<p style="font-size:15px;line-height:1.7;color:#53687b">Hi {{ $userName }}, you’ve started <strong>{{ $workspaceName }}</strong>. Invite your teammates, set working hours and plan your first task together.</p>
<p style="margin:26px 0"><a href="{{ rtrim(config('app.frontend_base_url', config('app.url')), '/') }}/workspaces" style="display:inline-block;padding:12px 20px;border-radius:6px;background:#277faf;color:#fff;text-decoration:none;font-size:14px;font-weight:700">Go to your workspace</a></p>
<p style="font-size:14px;line-height:1.7;color:#53687b">Start by adding people and setting the team’s availability. TaskOrbit will help keep assignments and schedules in one place.</p>
@endsection
