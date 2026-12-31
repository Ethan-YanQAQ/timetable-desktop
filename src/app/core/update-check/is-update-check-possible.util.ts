/**
 * Personal timetable fork: official Super Productivity releases must never
 * replace the customized timetable/overview. Disable the official desktop
 * update check (and its settings entry) entirely.
 *
 * PWA updates are a separate path: InitialPwaUpdateCheckService updates the
 * web app from our own GitHub Pages deployment and remains enabled.
 */
export const isUpdateCheckPossible = (): boolean => false;
