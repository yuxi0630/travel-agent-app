export type SseFrame = {event:string;data:string};

/** SSE framing shared by the upstream adapter and the browser; chunks need not align with lines or UTF-8. */
export async function* readSse(body:ReadableStream<Uint8Array>,signal:AbortSignal,limits={eventChars:600_000,totalBytes:2_000_000}):AsyncGenerator<SseFrame>{
  const reader=body.getReader(),decoder=new TextDecoder("utf-8",{fatal:true});
  let line="",data:string[]=[],event="message",frameSize=0,total=0,afterCr=false,ended=false;
  function consume(text:string){
    const frames:SseFrame[]=[];
    for(const char of text){
      if(afterCr&&char==="\n"){afterCr=false;continue;}
      afterCr=false;
      if(char!=="\r"&&char!=="\n"){
        line+=char;
        if(line.length+frameSize>limits.eventChars)throw new Error("SSE event too large");
        continue;
      }
      afterCr=char==="\r";
      if(line===""){
        if(data.length)frames.push({event,data:data.join("\n")});
        data=[];event="message";frameSize=0;
      }else if(!line.startsWith(":")){
        const colon=line.indexOf(":"),field=colon<0?line:line.slice(0,colon);
        let value=colon<0?"":line.slice(colon+1);if(value.startsWith(" "))value=value.slice(1);
        frameSize+=line.length;
        if(frameSize>limits.eventChars)throw new Error("SSE event too large");
        if(field==="data")data.push(value);else if(field==="event")event=value||"message";
      }
      line="";
    }
    return frames;
  }
  const abort=()=>{void reader.cancel().catch(()=>{});};
  signal.addEventListener("abort",abort,{once:true});
  try{
    signal.throwIfAborted();
    while(true){
      const item=await reader.read();signal.throwIfAborted();
      if(item.done){ended=true;for(const frame of consume(decoder.decode()))yield frame;break;}
      total+=item.value.byteLength;if(total>limits.totalBytes)throw new Error("SSE response too large");
      for(const frame of consume(decoder.decode(item.value,{stream:true})))yield frame;
    }
    // An event without a blank line is incomplete and must not be dispatched.
  }finally{
    signal.removeEventListener("abort",abort);
    if(!ended)await reader.cancel().catch(()=>{});
    reader.releaseLock();
  }
}
