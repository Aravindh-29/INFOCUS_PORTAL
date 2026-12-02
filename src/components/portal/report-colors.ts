import type {Project} from './types';

const projectPalette=['#2563eb','#f97316','#0d9488','#8554df','#de4268','#e39a07','#0896bc','#4f60b9','#bc4b97','#4d942f','#ad6038','#496c91'];

export function identityColor(id:string){
 let hash=0;
 for(const letter of id)hash=(Math.imul(hash,31)+letter.charCodeAt(0))>>>0;
 return 'hsl('+hash%360+' 66% 43%)';
}

export function reportProjectColors(projects:readonly Pick<Project,'id'|'name'>[]){
 const sorted=projects.slice().sort((a,b)=>a.name.localeCompare(b.name)||a.id.localeCompare(b.id));
 const colors=new Map(sorted.map((project,index)=>[project.id,projectPalette[index]??identityColor(project.id)]));
 colors.set('internal','#64748b');
 return colors;
}
