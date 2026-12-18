const prompts=import.meta.glob('./prompts/research/*/*.md',{query:'?raw',import:'default',eager:true}) as Record<string,string>
export const stages=['system','planning','writing','review'] as const
export function promptFor(mode:string,stage:string,defaults=false){
  const key='./prompts/research/'+mode+'/'+stage+'.md'
  return (!defaults&&typeof localStorage!=='undefined'&&localStorage.getItem(key))||prompts[key]?.trim()||''
}
export function setPrompt(mode:string,stage:string,text:string){
  const key='./prompts/research/'+mode+'/'+stage+'.md'
  if(text.trim())localStorage.setItem(key,text.trim())
  else localStorage.removeItem(key)
}
