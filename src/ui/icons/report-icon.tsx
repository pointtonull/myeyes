import {m} from 'malevic';

// A flag, for "Report this page".
export function ReportIcon(): Malevic.Child {
    return (
        <svg viewBox="0 0 16 16">
            <path fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" d="M3.5,14.5 V1.8" />
            <path fill="currentColor" d="M4.5,2 h9.5 l-2.6,3.5 l2.6,3.5 h-9.5 z" />
        </svg>
    );
}
