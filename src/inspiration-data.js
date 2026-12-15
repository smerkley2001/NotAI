// Original, editable starting points. These are examples, not customer designs.
export const inspirationCategories=Object.freeze(['Humor','Sports','Family','Personality','Work','Hobbies','Pets','Encouragement']);
const rows=[
['Humor','Occasionally ridiculous','Mostly responsible.','Occasionally ridiculous.','star'],
['Humor','Coffee first','Powered by coffee.','Supervised by nobody.','star'],
['Humor','Still learning','A work in progress.','With excellent snacks.','heart'],
['Sports','Soccer weekends','Soccer is my therapy.','Weekends are spoken for.','soccer'],
['Sports','Court time','Better on the court.','Always ready to play.','basketball'],
['Sports','One more rally','Here for the good rallies.','And the better company.','volleyball'],
['Family','Dad taxi','Dad by title.','Taxi driver by practice.','heart'],
['Family','My favorite people','Proud of my people.','Always in their corner.','heart'],
['Family','Family traditions','Making little memories.','With my favorite humans.','heart'],
['Personality','Quietly curious','Quietly confident.','Loudly curious.','books'],
['Personality','Perfectly imperfect','Proudly human.','Perfectly imperfect.','heart'],
['Personality','A little different','Never quite conventional.','Always quite myself.','star'],
['Work','Problem solver','Making things work.','One problem at a time.','star'],
['Work','Teaching moments','Here to learn and teach.','And ask better questions.','books'],
['Work','Team spirit','Good work takes people.','I bring my whole self.','heart'],
['Hobbies','Music always','Life has a soundtrack.','Mine needs more guitar.','guitar'],
['Hobbies','Bookish','One more chapter.','Then maybe another.','books'],
['Hobbies','Creative soul','Made of messy ideas.','And a little imagination.','art'],
['Pets','Dog person','My dog gets me.','Everyone else is learning.','paw'],
['Pets','Cat supervisor','Managed by a cat.','Paid in purrs.','paw'],
['Pets','Furry friends','More paws, more joy.','More lint on my clothes.','paw'],
['Encouragement','Keep going','Small steps count.','I am still moving.','star'],
['Encouragement','Be kind','Kindness is my thing.','Being human is enough.','heart'],
['Encouragement','My own pace','Not a race.','Just my own journey.','heart']
];
export const inspiration=Object.freeze(rows.map(([category,name,line1,line2,icon_key],i)=>Object.freeze({id:'idea-'+(i+1),category,name,line1,line2,icon_key})));
export function searchInspiration(category='',query=''){
 const term=String(query).trim().toLowerCase();
 return inspiration.filter(i=>(!category||i.category===category)&&(!term||[i.category,i.name,i.line1,i.line2].join(' ').toLowerCase().includes(term)));
}
