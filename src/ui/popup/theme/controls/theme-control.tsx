import {m} from 'malevic';

import {KitIcon} from '../../main-page/kit-icon';
import type {KitIconName} from '../../main-page/kit-icon';
import {Glyph} from '../glyph';
import type {GlyphName} from '../glyph';

// `kitIcon`: the coloured icons the popup's sliders use, so a quantity looks
// the same in both places. `icon`: the page's own tinted stroke glyphs.
interface ThemeControlProps {
    label: Malevic.Child;
    icon?: GlyphName;
    kitIcon?: KitIconName;
    stacked?: boolean;
}

export default function ThemeControl(props: ThemeControlProps, controls: Malevic.Child[]) {
    return (
        <span class={{'theme-control': true, 'theme-control--icon': Boolean(props.icon || props.kitIcon), 'theme-control--stacked': Boolean(props.stacked)}}>
            <label class="theme-control__label">
                {props.kitIcon ? (
                    <span class="theme-control__icon theme-control__icon--kit"><KitIcon name={props.kitIcon} /></span>
                ) : props.icon ? (
                    <Glyph name={props.icon} class={`theme-control__icon theme-control__icon--${props.icon}`} />
                ) : null}
                {props.label}
            </label>
            {controls}
        </span>
    );
}
