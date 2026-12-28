@extends('emails.layout')
@section('content')
<h1 style="margin:0 0 12px;font-size:25px;line-height:1.25;letter-spacing:-.5px">Your task updates</h1>
<p style="font-size:15px;line-height:1.7;color:#53687b">Here are the updates from tasks you follow.</p>
@foreach($items as $item)
<div style="padding:14px 0;border-bottom:1px solid #dce8ef">
    <a href="{{ $item['url'] }}" style="color:#1676aa;text-decoration:none;font-size:14px;font-weight:700">{{ $item['title'] }}</a>
</div>
@endforeach
<p style="margin:26px 0;font-size:13px;line-height:1.6;color:#61798c">You can change the email frequency from the task’s Follow setting.</p>
@endsection
