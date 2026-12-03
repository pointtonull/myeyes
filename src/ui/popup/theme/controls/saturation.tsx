import {m} from 'malevic';

import {Slider} from '../../../controls';

import {formatPercent} from './format';
import ThemeControl from './theme-control';

// The engine stores the opposite quantity (`theme.grayscale`, 100 = no colour
// left). The pages show Saturation, like the popup's slider row, so callers
// pass and receive `100 - grayscale` and convert at the boundary.
export default function Saturation(props: {value: number; onChange: (v: number) => void}) {
    return (
        <ThemeControl label="Saturation" kitIcon="saturation">
            <Slider
                value={props.value}
                min={0}
                max={100}
                step={1}
                formatValue={formatPercent}
                onChange={props.onChange}
            />
        </ThemeControl>
    );
}
