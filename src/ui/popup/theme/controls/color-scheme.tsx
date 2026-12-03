import {m} from 'malevic';

import {DropDown} from '../../../controls';

import ThemeControl from './theme-control';

interface ColorSchemeDropDownProps {
    selected: string;
    values: Array<{id: string; content: string}>;
    onChange: (value: string) => void;
}

export default function ColorSchemeDropDown(props: ColorSchemeDropDownProps) {
    function onColorSchemeChange(value: string) {
        props.onChange(value);
    }

    return (
        // "Palette", not "Color scheme": the Style group's Scheme is dark / light
        <ThemeControl label="Palette">
            <DropDown
                selected={props.selected}
                options={props.values}
                onChange={onColorSchemeChange}
            />
        </ThemeControl>
    );
}
