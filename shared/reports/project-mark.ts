export type ProjectMark = { kind: 'agriculture'|'health'|'shopping'|'robotics'|'electronics'; version: 1 };
export function projectMark(title:string,abstract:string):ProjectMark|undefined {
 if(!abstract.trim())return undefined;
 const text=(title+' '+abstract).toLowerCase();
 const kind=/agric|crop|plant|farm|زراع|نبات/.test(text)?'agriculture':/health|medic|nurse|pharma|صحة|طب/.test(text)?'health':/shop|store|retail|تسوق|متجر/.test(text)?'shopping':/robot|robotic|روبوت/.test(text)?'robotics':'electronics';
 return {kind,version:1};
}
export function projectMarkPaths(mark:ProjectMark):string[] {
 switch(mark.kind){
 case 'agriculture':return ['M32 48V27 M32 34C17 34 12 25 14 15C27 15 32 20 32 34 M32 27C32 15 41 9 52 10C52 22 45 29 32 27','M14 49H50 M20 55H44'];
 case 'health':return ['M25 12H39V25H52V39H39V52H25V39H12V25H25Z'];
 case 'shopping':return ['M9 14H16L23 43H49L55 23H19 M27 51A3 3 0 1 0 27 57A3 3 0 1 0 27 51 M46 51A3 3 0 1 0 46 57A3 3 0 1 0 46 51','M30 22V10 M24 16L30 10L36 16'];
 case 'robotics':return ['M17 22H47V47H17Z M24 31H26 M38 31H40 M25 40H39 M32 22V12 M12 29V40 M52 29V40 M24 47V55 M40 47V55'];
 default:return ['M20 20H44V44H20Z M27 27H37V37H27Z M25 12V20 M39 12V20 M25 44V52 M39 44V52 M12 25H20 M12 39H20 M44 25H52 M44 39H52'];
 }
}
export function projectMarkSvg(mark:ProjectMark):string{return '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64"><g fill="none" stroke="#496542" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">'+projectMarkPaths(mark).map(d=>'<path d="'+d+'"/>').join('')+'</g></svg>';}
export function projectMarkUrl(mark:ProjectMark):string{return 'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(projectMarkSvg(mark));}
