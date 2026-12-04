type FontIconDefinition = { icon: [number, number, string[], string, string | string[]] };

export default function FontIcon({ icon, size = 16, className }: { icon: FontIconDefinition; size?: number; className?: string }) {
    const [width, height, , , paths] = icon.icon;
    return <svg className={className} width={size} height={size} viewBox={`0 0 ${width} ${height}`} fill="currentColor" aria-hidden="true" focusable="false">
        {(Array.isArray(paths) ? paths : [paths]).map((path, index) => <path key={index} d={path} />)}
    </svg>;
}
