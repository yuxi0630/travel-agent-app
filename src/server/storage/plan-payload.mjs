/** Compact only persistence payloads. Runtime callers continue to receive full source objects. */
export function compactPlanPayload(value) {
  const original=value?.storageFormat===1?expandPlanPayload(value):value;
  const catalog={},keys=new Map();let next=0;
  function visit(node){
    if(Array.isArray(node))return node.map(visit);
    if(!node||typeof node!=="object")return node;
    const result={};
    for(const [key,item] of Object.entries(node)){
      if(key==="image"&&item?.attribution==="高德 POI 图片"){
        const {attribution,...image}=item;result.image=visit(image);
      }else if(key==="sources"&&Array.isArray(item)){
        result.sources=item.map(source=>{
          const details={url:source.url,title:source.title,snippet:Array.from(String(source.snippet||"").replace(/\s+/g," ").trim()).slice(0,300).join("").trimEnd(),retrievedAt:source.retrievedAt,provider:source.provider};
          const signature=JSON.stringify(details);
          let ref=keys.get(signature);if(!ref){ref=`e${++next}`;keys.set(signature,ref);catalog[ref]=details;}
          return {id:source.id,ref};
        });
      }else result[key]=visit(item);
    }
    return result;
  }
  return {...visit(original),storageFormat:1,storedSources:catalog};
}
export function expandPlanPayload(value){
  if(value?.storageFormat!==1)return value;
  const catalog=value.storedSources||{};
  function visit(node){
    if(Array.isArray(node))return node.map(visit);
    if(!node||typeof node!=="object")return node;
    const result={};
    for(const [key,item] of Object.entries(node)){
      if(key==="storageFormat"||key==="storedSources")continue;
      if(key==="image"&&item?.url&&!Object.hasOwn(item,"attribution"))result.image={...visit(item),attribution:"高德 POI 图片"};
      else if(key==="sources"&&Array.isArray(item))result.sources=item.map(source=>{
        if(!source.ref)return source;
        if(!catalog[source.ref])throw new Error("Missing persisted source reference");
        return {id:source.id,...catalog[source.ref]};
      });else result[key]=visit(item);
    }
    return result;
  }
  return visit(value);
}
