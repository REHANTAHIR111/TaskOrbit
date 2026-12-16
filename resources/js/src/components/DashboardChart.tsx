import { useEffect, useMemo, useState } from 'react';
import ReactApexChart from 'react-apexcharts';
import type { ApexOptions } from 'apexcharts';
import './DashboardChart.css';

type Props = { type: 'area' | 'bar' | 'donut'; labels: string[]; series: number[] | { name: string; data: number[] }[]; label: string; height?: number; unit?: string };
export default function DashboardChart({ type, labels, series, label, height = 240, unit = '' }: Props) {
    const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'));
    useEffect(() => { const observer = new MutationObserver(() => setDark(document.documentElement.classList.contains('dark'))); observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] }); return () => observer.disconnect(); }, []);
    const colors = useMemo(() => {
        const css = getComputedStyle(document.documentElement);
        const palette = ['--to-brand', '--to-green', '--to-amber', '--to-red', '--to-violet'].map((key, index) => css.getPropertyValue(key).trim() || ['#64b5e5', '#55bd9b', '#e6af58', '#e77d8e', '#a18be1'][index]);
        return type === 'donut' ? [palette[1], palette[0], palette[3], palette[2], palette[4]] : palette;
    }, [dark, type]);
    const empty = type === 'donut' ? !(series as number[]).some(value => value > 0) : false;
    const countTicks = type !== 'donut' && !unit ? Math.min(4, Math.max(1, Math.ceil(Math.max(0, ...(series as { data: number[] }[]).flatMap(item => item.data))))) : 4;
    const options = useMemo<ApexOptions>(() => ({
        theme: { mode: dark ? 'dark' : 'light' },
        chart: { background: 'transparent', fontFamily: 'Manrope, sans-serif', foreColor: dark ? '#a6bdcf' : '#607b91', toolbar: { show: false }, zoom: { enabled: false }, animations: { enabled: !window.matchMedia('(prefers-reduced-motion: reduce)').matches, speed: 320 }, parentHeightOffset: 0, redrawOnParentResize: true, redrawOnWindowResize: true },
        colors, stroke: { curve: 'smooth', width: type === 'area' ? 3 : type === 'donut' ? 4 : 0, colors: type === 'donut' ? [dark ? '#1d3042' : '#ffffff'] : undefined },
        fill: { type: type === 'area' ? 'gradient' : 'solid', gradient: { shadeIntensity: 0, opacityFrom: .32, opacityTo: .025, stops: [0, 95, 100] } },
        dataLabels: { enabled: false },
        plotOptions: { bar: { borderRadius: 5, columnWidth: '42%' }, pie: { expandOnClick: false, donut: { size: '76%', labels: { show: true, name: { show: true, fontSize: '12px' }, value: { show: true, fontSize: '27px', fontWeight: 650 }, total: { show: true, showAlways: true, label: 'Total tasks', fontSize: '12px', formatter: w => String(w.globals.seriesTotals.reduce((sum: number, value: number) => sum + value, 0)) } } } } },
        labels,
        legend: { show: type === 'donut', position: 'bottom', fontSize: '12px', labels: { colors: dark ? '#b5cad9' : '#425f76' }, markers: { size: 4, shape: 'circle' }, itemMargin: { horizontal: 10, vertical: 6 } },
        grid: { borderColor: dark ? '#ffffff12' : '#247db514', strokeDashArray: 4, padding: { left: 8, right: 12, top: 8, bottom: 0 } },
        xaxis: { categories: labels, axisBorder: { show: false }, axisTicks: { show: false }, labels: { rotate: 0, hideOverlappingLabels: true, trim: true, style: { fontSize: '11px' } }, tooltip: { enabled: false }, crosshairs: { stroke: { color: colors[0], dashArray: 4 } } },
        yaxis: { min: 0, forceNiceScale: true, tickAmount: countTicks, decimalsInFloat: unit ? 1 : 0, labels: { formatter: value => `${Math.round(value * 10) / 10}${unit}`, style: { fontSize: '11px' } } },
        tooltip: { theme: dark ? 'dark' : 'light', shared: type !== 'donut', intersect: false, y: { formatter: (value: number) => `${Math.round(value * 100) / 100}${unit}` } },
        states: { hover: { filter: { type: 'lighten', value: .06 } }, active: { filter: { type: 'none' } } },
    }), [dark, colors, labels, type, unit, countTicks]);
    return <div className="orbit-dashboard-chart" role="img" aria-label={label}>{empty ? <div className="orbit-chart-empty"><span /><strong>No task data yet</strong><small>Your real task totals will appear here.</small></div> : <ReactApexChart type={type} width="100%" height={height} options={options} series={series} />}<span className="sr-only">{label}</span></div>;
}
