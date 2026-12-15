// Public starting points. A published owner collection with the same slug
// takes over its address, and archiving it retires that address.
const base=[
 ['dog-lovers','Dog lovers','For the human at the other end of the leash.','Turn a muddy walk, a rescue story or your dog’s best habit into a shirt.','paw','#F5BE77',[
  ['Dog hair','My dog sheds.','I wear the evidence.'],
  ['The walker','Out walking my dog.','For the third time today.'],
  ['Rescue','I rescued a dog.','We disagree about who saved who.']]],
 ['soccer','Soccer','Your game, in your words.','Make a shirt for the player, coach or sideline regular in your life.','soccer','#62DCC4',[
  ['Game day','Available most weekends.','Unless there is a match.'],
  ['Goalkeeper','I stop goals.','And occasionally traffic.'],
  ['Sidelines','Here for my favorite player.','Loudly.']]],
 ['teachers','Teachers','For the ones who make it click.','Give a favorite teacher a classroom inside joke, or wear your own.','books','#9DD6FF',[
  ['Teacher voice','I have a teacher voice.','I can use it anywhere.'],
  ['One more story','Just one more chapter.','Said every teacher ever.'],
  ['Little victories','I teach tiny humans.','They teach me patience.']]],
 ['grandparents','Grandparents','The title they love to wear.','Make their nickname, a family saying or a grandkid’s best line the whole design.','heart','#FF9E9F',[
  ['Grandparent rules','My house. My rules.','Ask the grandkids.'],
  ['Grandma','They call me Grandma.','I call them back immediately.'],
  ['Grandpa','Grandpa by day.','Snack supplier by demand.']]]
];
export const templates=base.map(([slug,name,headline,description,key,color,ideas])=>({
  slug,name,headline,description,colors:[color,'#FFFFFF','#116655'],
  garment_colors:['black','navy','white','red','sport-grey','royal','charcoal','forest-green'],
  symbols:[{key,label:key[0].toUpperCase()+key.slice(1),image:null}],
  starters:ideas.map(([name,line1,line2],index)=>({id:slug+'-'+(index+1),name,line1,line2,icon_key:key,accent_color:color}))
}));
export const shortSlugs=[...templates.map(t=>t.slug),'christmas'];
export const collectionPath=slug=>(shortSlugs.includes(slug)?'/':'/c/')+encodeURIComponent(slug);
export function campaignDesign(idea){
  return {line1:idea.line1,line2:idea.line2,icon_key:idea.icon_key,shirt_color:'black',font_key:'modern',accent_color:idea.accent_color};
}
