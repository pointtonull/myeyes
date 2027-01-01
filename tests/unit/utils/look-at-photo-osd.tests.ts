import {lookAtPhotoOSD, nothingToLookAtOSD} from '../../../src/utils/look-at-photo-osd';

describe('MyEyes! look at a photo OSD', () => {
    it('says what to do once armed', () => {
        expect(lookAtPhotoOSD()).toEqual({title: 'Look at a photo', note: 'Tap a dimmed photo to see it as it is', icon: 'enabled'});
    });

    it('says there is nothing to look at where MyEyes! is not running', () => {
        expect(nothingToLookAtOSD()).toEqual({title: 'Nothing to look at', note: 'MyEyes is not darkening this page', icon: 'disabled'});
    });
});
