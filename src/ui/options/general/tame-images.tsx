import {m} from 'malevic';

import type {ViewProps} from '../../../definitions';
import {CheckButton} from '../../controls';

export function TameImages(props: ViewProps): Malevic.Child {
    function onTameImagesChange(checked: boolean) {
        props.actions.changeSettings({tameImages: checked});
    }

    return (
        <CheckButton
            checked={props.data.settings.tameImages}
            label="Tame bright images"
            description={props.data.settings.tameImages ?
                'Bright photos are dimmed, white diagrams and logos are inverted' :
                'Photos, diagrams and logos stay as the page draws them'}
            onChange={onTameImagesChange}
        />
    );
}
