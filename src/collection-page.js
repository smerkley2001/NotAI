import {campaignDesign} from './collections.js';
import {ideaDesign} from './occasion-public.js';
import {shirtPreview} from './proof.js';

import {connectCollectionLinks} from './growth-client.js';
connectCollectionLinks();
const page=JSON.parse(document.getElementById('campaign').textContent);
for(const host of document.querySelectorAll('[data-idea]')){
 const idea=page.starters[Number(host.dataset.idea)];
 host.append(shirtPreview(page.id?ideaDesign(page,idea):campaignDesign(idea)));
}
