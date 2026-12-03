import {renderSizeGuide} from './size-guide.js';
const root=document.getElementById('size-charts');
renderSizeGuide(root,new URLSearchParams(location.search).get('style')).catch(()=>{root.textContent='The size chart could not be loaded. Please try again.';});
