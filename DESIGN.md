# TaskOrbit design system

The active application uses taskorbit-design.css for light and dark tokens, shared controls, navigation, forms, tables, authentication and dialogs. Dashboard-specific layout lives alongside the dashboard. The stylesheet entry loads Tailwind utilities and the SweetAlert base styles without the previous template theme.

Headless UI handles the keyboard command palette, navigation drawer and account menu. Mantine DataTable handles desktop selection, pagination and sorting. The mobile record list uses the same columns, data and actions. React Select supplies creatable priorities and workday selection. SweetAlert continues handling scheduling previews and confirmations. Native date and time inputs retain the existing field values and browser controls. ApexCharts renders workload and priority data.

References for interaction and information hierarchy include [Linear](https://linear.app/changelog/2026-03-12-ui-refresh), [Raycast](https://manual.raycast.com/keyboard-shortcuts), and [Sunsama](https://help.sunsama.com/docs/getting-started/basics/daily-planning-the-basics/).
