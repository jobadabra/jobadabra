// Connects an application's actions (renderer/pages/session-menu.js) to nothing, for a unit test that draws the drawer without app.js: the drawer's icons are drawn with every draw of its card.
import {init} from '../renderer/pages/session-menu.js';

init({cv: () => [], form: () => null, page: () => null, panelDead: () => false, logShown: () => false});
