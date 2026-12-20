"use client";

import { useEffect, useState } from "react";
import { Bot, Check, MessageCircle, Plus, Send, Sparkles, Trash2 } from "lucide-react";
import { Badge, Button, Empty, PageHead, Panel } from "./ui.js";
import { api, useWorkspace } from "./client.js";
import { dateLabel } from "@/lib/domain";

const suggestions=["What are my most urgent tasks?","Which tasks are blocking my progress?","What did we decide in the last meeting?","Suggest a schedule for tomorrow"];
export function CommandCentre() {
  const {data,route,navigate,nav,act,notify}=useWorkspace();
  const [messages,setMessages]=useState([]);
  const [loaded,setLoaded]=useState(null);
  const [text,setText]=useState("");
  const [busy,setBusy]=useState(false);
  const [actionBusy,setActionBusy]=useState(null);
  const thread=route.id||null;
  useEffect(()=>{
    if(!thread){setMessages([]);setLoaded(null);return;}
    let live=true;
    api("thread?id="+encodeURIComponent(thread)).then(value=>{if(live){setMessages(value);setLoaded(thread);}}).catch(error=>{if(live){notify(error.message,"error");setLoaded(thread);}});
    return ()=>{live=false;};
  },[thread,data.chats]);
  async function send(event) {
    event?.preventDefault();
    if(!text.trim()||busy)return;
    setBusy(true);
    try{
      const answer=await act("chat",{id:thread,message:text},{success:"Response saved"});
      setText("");navigate("command",{id:answer.conversation.id});
      const next=await api("thread?id="+answer.conversation.id);setMessages(next);setLoaded(answer.conversation.id);
    }catch{}finally{setBusy(false);}
  }
  async function approval(message,approve) {
    setActionBusy(message.id);
    try {
      const next=await act("approve-command",{id:message.id,approve},{success:approve?"Approved actions completed":"Actions rejected"});
      setMessages(previous=>previous.map(item=>item.id===next.id?next:item));
    }catch{}finally{setActionBusy(null);}
  }
  async function remove(id) {
    if(!window.confirm("Delete this conversation and its messages?"))return;
    try{await act("delete",{id,table:"ai_conversations",confirmed:true},{success:"Conversation deleted"});if(thread===id)navigate("command");}catch{}
  }
  return <>
    <PageHead title="AI Command Centre" description="Ask about your work and review proposed changes before applying them."><Button variant="primary" onClick={()=>{navigate("command");setText("");}}><Plus size={17}/> New conversation</Button></PageHead>
    <div className="command-grid">
      <Panel title="Conversations" icon={MessageCircle}>
        {data.chats.length?<div className="dashboard-list">{data.chats.map(item=><div className={"dashboard-note "+(thread===item.id?"selected-row":"")} key={item.id}>
          <a className="row-main" {...nav("command",{id:item.id})}><strong>{item.title}</strong><span>{dateLabel(item.updated_at,data.settings)}</span></a>
          <Button variant="ghost" size="icon" aria-label={"Delete conversation "+item.title} onClick={()=>remove(item.id)}><Trash2 size={15}/></Button>
        </div>)}</div>:<Empty icon={MessageCircle} title="No saved conversations"/>}
      </Panel>
      <section className="panel command-thread">
        {thread&&loaded!==thread?<div className="skeleton skeleton-panel"/>:
          !messages.length?<div className="command-empty"><span className="empty-icon"><Bot size={25}/></span><h2>What would you like to work on?</h2>
            <div className="chips">{suggestions.map(question=><Button key={question} size="sm" onClick={()=>setText(question)}>{question}</Button>)}</div></div>:
            <div className="messages" aria-live="polite">{messages.map(message=><article className={"message message-"+message.role} key={message.id}>
              <div className="message-who">{message.role==="assistant"?<><Sparkles size={15}/> Organiser</>:data.settings.display_name}</div>
              <p>{message.body}</p>
              {message.references_json?.length>0&&<div className="chips message-sources">{message.references_json.map(reference=><a className="plain-link" key={reference.id}
                {...nav(reference.view,{id:reference.id})}>{reference.title}</a>)}</div>}
              {message.action?.length>0&&<div className="action-review"><div className="simple-row"><strong>Proposed changes</strong><Badge tone={message.action_state==="approved"?"teal":"violet"}>{message.action_state}</Badge></div>
                {message.action.map(item=><div key={item.task_id} className="command-proposal"><a className="plain-link" {...nav("tasks",{id:item.task_id})}>{item.title}</a>
                  <span>{item.kind==="complete_task"?"Mark completed":(item.previous?"Move work block to ":"Schedule work block for ")+dateLabel(item.start_at,data.settings,{day:"numeric",month:"short",hour:"2-digit",minute:"2-digit"})+"–"+dateLabel(item.end_at,data.settings,{hour:"2-digit",minute:"2-digit"})}</span>
                </div>)}
                {message.action_state==="pending"&&<div className="page-actions"><Button size="sm" onClick={()=>approval(message,false)}>Reject</Button>
                  <Button size="sm" variant="primary" busy={actionBusy===message.id} onClick={()=>approval(message,true)}><Check size={16}/> Approve changes</Button></div>}
              </div>}
            </article>)}</div>}
        <form className="command-form" onSubmit={send}>
          <textarea aria-label="Ask the organiser" rows={3} required maxLength={6000} value={text} onChange={event=>setText(event.target.value)} placeholder="Ask about tasks, projects or your schedule…"/>
          <div className="simple-row"><small>Relevant workspace context is sent to OpenRouter.</small><Button type="submit" variant="primary" disabled={!text.trim()} busy={busy}><Send size={16}/> Send</Button></div>
        </form>
      </section>
    </div>
  </>;
}
