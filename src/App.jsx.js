import { useState, useRef, useEffect } from "react";

const C = {
  bg:"#0c0e14",surface:"#13161f",card:"#1a1d2a",border:"#252836",
  accent:"#00c2a8",red:"#f05252",green:"#22c55e",yellow:"#f59e0b",
  text:"#e8eaf0",muted:"#6b7694",mono:"'JetBrains Mono','Fira Mono',monospace",
};

const fmtBRL = n => new Intl.NumberFormat("pt-BR",{style:"currency",currency:"BRL"}).format(n??0);
const fmt = (n,d=2) => new Intl.NumberFormat("pt-BR",{minimumFractionDigits:d,maximumFractionDigits:d}).format(n??0);
const today = () => new Date().toISOString().slice(0,10);

async function hashStr(s) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return Array.from(new Uint8Array(buf)).map(b=>b.toString(16).padStart(2,"0")).join("");
}

const CATEGORIES = ["Alimentação","Saúde","Transporte","Moradia","Lazer","Educação","Investimento","Receita","Outros"];
const CAT_COLOR = {
  "Alimentação":"#f59e0b","Saúde":"#22c55e","Transporte":"#3b82f6",
  "Moradia":"#8b5cf6","Lazer":"#ec4899","Educação":"#06b6d4",
  "Investimento":"#00c2a8","Receita":"#22c55e","Outros":"#6b7694",
};

function guessCategory(desc) {
  const d = desc.toLowerCase();
  if (/ifood|restaurante|mercado|supermercado|padaria|lanche|pizza|burger/.test(d)) return "Alimentação";
  if (/uber|99|taxi|combustível|gasolina|posto|metro|ônibus/.test(d)) return "Transporte";
  if (/farmácia|hospital|médico|clínica|plano de saúde|drogaria/.test(d)) return "Saúde";
  if (/aluguel|condomínio|água|luz|energia|internet|telefone/.test(d)) return "Moradia";
  if (/netflix|spotify|cinema|show|teatro|steam|jogo/.test(d)) return "Lazer";
  if (/escola|faculdade|curso|livro|udemy|alura/.test(d)) return "Educação";
  if (/tesouro|fii|ação|cdb|lci|lca|xp|rico|clear|b3|corretora/.test(d)) return "Investimento";
  if (/salário|pagamento|transferência recebida|pix recebido/.test(d)) return "Receita";
  return "Outros";
}

function parseOFX(text) {
  const txns = [];
  const blocks = text.match(/<STMTTRN>([\s\S]*?)<\/STMTTRN>/gi) || [];
  blocks.forEach(block => {
    const get = tag => { const m = block.match(new RegExp(`<${tag}>([^<\n]+)`,"i")); return m?m[1].trim():""; };
    const raw = get("DTPOSTED");
    const date = raw ? `${raw.slice(0,4)}-${raw.slice(4,6)}-${raw.slice(6,8)}` : today();
    const amount = parseFloat(get("TRNAMT").replace(",",".")) || 0;
    const description = get("MEMO") || get("NAME") || "Sem descrição";
    txns.push({ id:crypto.randomUUID(), date, amount, description, category:guessCategory(description) });
  });
  return txns;
}

function parseCSV(text) {
  return text.trim().split("\n").slice(1).map(line => {
    const p = line.split(/[;,](?=(?:[^"]*"[^"]*")*[^"]*$)/);
    const date = (p[0]||today()).trim().replace(/"/g,"");
    const description = (p[1]||"Sem descrição").trim().replace(/"/g,"");
    const raw = (p[2]||"0").trim().replace(/"/g,"").replace("R$","").trim().replace(/\./g,"").replace(",",".");
    const amount = parseFloat(raw) || 0;
    return { id:crypto.randomUUID(), date, amount, description, category:guessCategory(description) };
  }).filter(t=>t.description);
}

// Fallback de Storage para funcionar fora do Artifact
const storage = window.storage || {
  get: async (k) => { const v = localStorage.getItem(k); return v ? { value: v } : null; },
  set: async (k, v) => localStorage.setItem(k, v)
};

async function loadUserData(username) {
  try {
    const res = await storage.get(`finagent:${username}:data`);
    return res ? JSON.parse(res.value) : { transactions:[], portfolio:[] };
  } catch { return { transactions:[], portfolio:[] }; }
}
async function saveUserData(username, data) {
  try { await storage.set(`finagent:${username}:data`, JSON.stringify(data)); } catch(e) { console.error(e); }
}
async function getUserHash(username) {
  try { const r = await storage.get(`finagent:auth:${username}`); return r?r.value:null; } catch { return null; }
}
async function setUserHash(username, hash) {
  try { await storage.set(`finagent:auth:${username}`, hash); } catch(e) { console.error(e); }
}

async function askGemini(messages, systemInstruction, apiKey) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=${apiKey}`;
  const contents = messages.map(m => ({
    role: m.role === "assistant" ? "model" : "user",
    parts: [{ text: m.content }]
  }));

  const payload = {
    contents,
    systemInstruction: { parts: [{ text: systemInstruction }] },
    generationConfig: { temperature: 0.4, maxOutputTokens: 1000 }
  };

  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    const errorData = await res.json();
    throw new Error(errorData.error?.message || "Erro na comunicação com o Gemini.");
  }

  const data = await res.json();
  return data.candidates?.[0]?.content?.parts?.[0]?.text || "Não foi possível obter resposta.";
}

function MiniBar({ data, height=90 }) {
  if (!data.length) return null;
  const max = Math.max(...data.map(d=>Math.abs(d.value)),1);
  return (
    <div style={{display:"flex",alignItems:"flex-end",gap:4,height}}>
      {data.map((d,i)=>(
        <div key={i} style={{flex:1,display:"flex",flexDirection:"column",alignItems:"center",gap:3}}>
          <div style={{width:"100%",background:d.color||C.accent,borderRadius:3,
            height:`${(Math.abs(d.value)/max)*(height-20)}px`,minHeight:2,transition:"height .4s ease"}}/>
          <span style={{fontSize:9,color:C.muted,whiteSpace:"nowrap"}}>{d.label}</span>
        </div>
      ))}
    </div>
  );
}

function Donut({ segments, size=120 }) {
  const r=40,cx=60,cy=60,circ=2*Math.PI*r;
  const total=segments.reduce((s,g)=>s+g.value,0)||1;
  let offset=0;
  return (
    <svg width={size} height={size} viewBox="0 0 120 120">
      <circle cx={cx} cy={cy} r={r} fill="none" stroke={C.border} strokeWidth={16}/>
      {segments.map((seg,i)=>{
        const dash=(seg.value/total)*circ,gap=circ-dash;
        const el=<circle key={i} cx={cx} cy={cy} r={r} fill="none" stroke={seg.color} strokeWidth={16}
          strokeDasharray={`${dash} ${gap}`} strokeDashoffset={-offset}
          style={{transform:"rotate(-90deg)",transformOrigin:"50% 50%"}}/>;
        offset+=dash; return el;
      })}
    </svg>
  );
}

const st = {
  input:{background:C.surface,border:`1px solid ${C.border}`,borderRadius:8,padding:"9px 12px",color:C.text,fontSize:13,outline:"none",width:"100%",transition:"border-color .2s"},
  select:{background:C.surface,border:`1px solid ${C.border}`,borderRadius:8,padding:"9px 12px",color:C.text,fontSize:13,outline:"none"},
  btn:(v="primary")=>({padding:"9px 20px",borderRadius:8,border:v==="secondary"?`1px solid ${C.border}`:"none",cursor:"pointer",fontWeight:600,fontSize:13,background:v==="primary"?C.accent:v==="danger"?"#f0525222":C.surface,color:v==="primary"?C.bg:v==="danger"?C.red:C.text,transition:"opacity .15s"}),
  card:{background:C.card,border:`1px solid ${C.border}`,borderRadius:12,padding:20,marginBottom:16},
  label:{fontSize:11,color:C.muted,marginBottom:4,display:"block",textTransform:"uppercase",letterSpacing:.6},
  row:{display:"flex",gap:10,alignItems:"flex-end",flexWrap:"wrap"},
  kpi:(color)=>({background:C.card,border:`1px solid ${C.border}`,borderRadius:12,padding:"16px 20px",borderLeft:`3px solid ${color}`}),
  kpiLabel:{fontSize:11,color:C.muted,textTransform:"uppercase",letterSpacing:.8,marginBottom:6},
  kpiValue:{fontFamily:C.mono,fontSize:21,fontWeight:700,color:C.text},
  sectionTitle:{fontSize:11,fontWeight:600,color:C.muted,textTransform:"uppercase",letterSpacing:1,marginBottom:14},
  tag:(color)=>({display:"inline-block",padding:"2px 8px",borderRadius:20,fontSize:11,fontWeight:600,background:`${color}22`,color}),
  txnRow:{display:"flex",alignItems:"center",justifyContent:"space-between",padding:"10px 0",borderBottom:`1px solid ${C.border}`},
  bubble:(role)=>({maxWidth:"78%",padding:"10px 14px",borderRadius:role==="user"?"14px 14px 4px 14px":"14px 14px 14px 4px",background:role==="user"?C.accent:C.card,color:role==="user"?C.bg:C.text,fontSize:13,lineHeight:1.65,alignSelf:role==="user"?"flex-end":"flex-start",border:role==="assistant"?`1px solid ${C.border}`:"none",whiteSpace:"pre-wrap"}),
};

function LoginScreen({ onLogin }) {
  const [mode,setMode]=useState("login");
  const [username,setUsername]=useState("");
  const [password,setPassword]=useState("");
  const [error,setError]=useState("");
  const [loading,setLoading]=useState(false);

  const submit = async () => {
    setError("");
    if (!username.trim()||!password.trim()){setError("Preencha usuário e senha.");return;}
    if (username.trim().length<3){setError("Usuário deve ter ao menos 3 caracteres.");return;}
    if (password.length<4){setError("Senha deve ter ao menos 4 caracteres.");return;}
    setLoading(true);
    try {
      const hash = await hashStr(password+username.toLowerCase());
      const stored = await getUserHash(username.toLowerCase());
      if (mode==="register") {
        if (stored){setError("Usuário já existe. Faça login.");setLoading(false);return;}
        await setUserHash(username.toLowerCase(), hash);
        onLogin(username.toLowerCase());
      } else {
        if (!stored){setError("Usuário não encontrado. Crie uma conta.");setLoading(false);return;}
        if (stored!==hash){setError("Senha incorreta.");setLoading(false);return;}
        onLogin(username.toLowerCase());
      }
    } catch { setError("Erro de conexão. Tente novamente."); }
    setLoading(false);
  };

  return (
    <div style={{background:C.bg,minHeight:"100vh",display:"flex",alignItems:"center",justifyContent:"center",fontFamily:"'Inter',sans-serif"}}>
      <style>{`@import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@700&display=swap');*{box-sizing:border-box}`}</style>
      <div style={{width:"100%",maxWidth:380,padding:16}}>
        <div style={{textAlign:"center",marginBottom:36}}>
          <div style={{fontFamily:C.mono,fontSize:26,color:C.accent,fontWeight:700,letterSpacing:-1,marginBottom:6}}>◈ finAgent</div>
          <div style={{color:C.muted,fontSize:13}}>Seu agente financeiro pessoal</div>
        </div>
        <div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:16,padding:28}}>
          <div style={{display:"flex",background:C.surface,borderRadius:8,padding:3,marginBottom:24}}>
            {[["login","Entrar"],["register","Criar conta"]].map(([m,l])=>(
              <button key={m} onClick={()=>{setMode(m);setError("");}}
                style={{flex:1,padding:"7px 0",borderRadius:6,border:"none",cursor:"pointer",fontSize:13,fontWeight:600,
                  background:mode===m?C.accent:"transparent",color:mode===m?C.bg:C.muted,
                  boxShadow:mode===m?`0 0 12px ${C.accent}44`:"none",transition:"all .2s"}}>{l}</button>
            ))}
          </div>
          <div style={{marginBottom:14}}>
            <label style={st.label}>Usuário</label>
            <input style={st.input} placeholder="seu_usuario" value={username}
              onChange={e=>setUsername(e.target.value)} onKeyDown={e=>e.key==="Enter"&&submit()} autoFocus/>
          </div>
          <div style={{marginBottom:20}}>
            <label style={st.label}>Senha</label>
            <input style={st.input} type="password" placeholder="••••••" value={password}
              onChange={e=>setPassword(e.target.value)} onKeyDown={e=>e.key==="Enter"&&submit()}/>
          </div>
          {error&&<div style={{background:"#f0525218",color:C.red,borderRadius:8,padding:"8px 12px",fontSize:12,marginBottom:14}}>{error}</div>}
          <button style={{...st.btn(),width:"100%",padding:"11px 0"}} onClick={submit} disabled={loading}>
            {loading?"Aguarde...":mode==="login"?"Entrar":"Criar conta"}
          </button>
          <div style={{marginTop:16,fontSize:11,color:C.muted,textAlign:"center",lineHeight:1.6}}>
            Os seus dados são guardados localmente no seu dispositivo.
          </div>
        </div>
      </div>
    </div>
  );
}

function MainApp({ username, onLogout }) {
  const [tab,setTab]=useState("dashboard");
  const [transactions,setTxns]=useState([]);
  const [portfolio,setPortfolio]=useState([]);
  const [chatHistory,setChat]=useState([]);
  const [chatInput,setChatInput]=useState("");
  const [chatLoading,setChatLoad]=useState(false);
  const [dataLoading,setDataLoad]=useState(true);
  const [toast,setToast]=useState("");
  const [newTxn,setNewTxn]=useState({date:today(),description:"",amount:"",category:"Outros",type:"expense"});
  const [newAsset,setNewAsset]=useState({ticker:"",name:"",type:"FII",qty:"",avgPrice:"",currentPrice:""});
  const [fileError,setFileError]=useState("");
  const [txnFilter,setTxnFilter]=useState("");
  const [geminiKey, setGeminiKey] = useState(() => localStorage.getItem("finagent:gemini_key") || "");

  const fileRef=useRef(); const chatEnd=useRef(); const saveTimer=useRef();

  useEffect(()=>{
    loadUserData(username).then(data=>{
      setTxns(data.transactions||[]);
      setPortfolio(data.portfolio||[]);
      setDataLoad(false);
    });
  },[username]);

  useEffect(()=>{ chatEnd.current?.scrollIntoView({behavior:"smooth"}); },[chatHistory]);

  const showToast = msg => { setToast(msg); setTimeout(()=>setToast(""),2500); };

  const triggerSave = (txns,port) => {
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(()=>saveUserData(username,{transactions:txns,portfolio:port}),800);
  };
  const updateTxns = fn => setTxns(prev=>{ const next=fn(prev); triggerSave(next,portfolio); return next; });
  const updatePort = fn => setPortfolio(prev=>{ const next=fn(prev); triggerSave(transactions,next); return next; });

  const expenses=transactions.filter(t=>t.amount<0);
  const income=transactions.filter(t=>t.amount>0);
  const totalExp=expenses.reduce((s,t)=>s+Math.abs(t.amount),0);
  const totalInc=income.reduce((s,t)=>s+t.amount,0);
  const balance=totalInc-totalExp;
  const portTotal=portfolio.reduce((s,a)=>s+a.qty*a.currentPrice,0);
  const portCost=portfolio.reduce((s,a)=>s+a.qty*a.avgPrice,0);
  const portGain=portTotal-portCost;

  const byCategory=CATEGORIES.map(cat=>({
    label:cat,value:expenses.filter(t=>t.category===cat).reduce((s,t)=>s+Math.abs(t.amount),0),color:CAT_COLOR[cat]
  })).filter(c=>c.value>0);

  const monthlyData=(()=>{
    const m={};
    expenses.forEach(t=>{ const k=t.date.slice(0,7); m[k]=(m[k]||0)+Math.abs(t.amount); });
    return Object.entries(m).sort().slice(-6).map(([k,v])=>({label:k.slice(5),value:v,color:C.accent}));
  })();

  const filteredTxns=transactions.filter(t=>
    !txnFilter||t.description.toLowerCase().includes(txnFilter.toLowerCase())||
    t.category.toLowerCase().includes(txnFilter.toLowerCase())
  );

  const handleFile = e => {
    setFileError("");
    const file=e.target.files[0]; if(!file)return;
    const reader=new FileReader();
    reader.onload=ev=>{
      try {
        const text=ev.target.result;
        const parsed=file.name.toLowerCase().endsWith(".ofx")||file.name.toLowerCase().endsWith(".ofc")?parseOFX(text):parseCSV(text);
        if(!parsed.length){setFileError("Nenhuma transação encontrada. Verifique o formato.");return;}
        updateTxns(prev=>[...prev,...parsed]);
        setTab("gastos");
        showToast(`✓ ${parsed.length} transações importadas`);
      } catch { setFileError("Erro ao processar arquivo. Use OFX ou CSV (data;descrição;valor)."); }
    };
    reader.readAsText(file,"utf-8"); e.target.value="";
  };

  const addTxn = () => {
    if(!newTxn.description||!newTxn.amount)return;
    const amount=newTxn.type==="expense"?-Math.abs(parseFloat(newTxn.amount)):Math.abs(parseFloat(newTxn.amount));
    updateTxns(prev=>[...prev,{...newTxn,amount,id:crypto.randomUUID()}]);
    setNewTxn({date:today(),description:"",amount:"",category:"Outros",type:"expense"});
    showToast("✓ Transação salva");
  };

  const addAsset = () => {
    if(!newAsset.ticker||!newAsset.qty||!newAsset.avgPrice||!newAsset.currentPrice)return;
    updatePort(prev=>[...prev,{...newAsset,id:crypto.randomUUID(),
      qty:parseFloat(newAsset.qty),
      avgPrice:parseFloat(newAsset.avgPrice.replace(",",".")),
      currentPrice:parseFloat(newAsset.currentPrice.replace(",",".")),
    }]);
    setNewAsset({ticker:"",name:"",type:"FII",qty:"",avgPrice:"",currentPrice:""});
    showToast("✓ Ativo salvo");
  };

  const saveGeminiKey = (key) => {
    setGeminiKey(key);
    localStorage.setItem("finagent:gemini_key", key);
    showToast("Chave API guardada");
  };

  const sendChat = async () => {
    if(!chatInput.trim()||chatLoading)return;
    if(!geminiKey.trim()){
      setChat(prev=>[...prev,{role:"assistant",content:"Por favor, configure a sua Chave API do Gemini no topo deste separador para poder conversar."}]);
      return;
    }

    const userMsg=chatInput.trim(); setChatInput("");
    setChat(prev=>[...prev,{role:"user",content:userMsg}]);
    setChatLoad(true);

    const system=`Você é um assistente financeiro pessoal especializado no mercado brasileiro. Seja direto e objetivo.

DADOS DO USUÁRIO (${username}):
Transações recentes (${transactions.length} total):
${transactions.slice(-30).map(t=>`${t.date} | ${t.description} | ${fmtBRL(t.amount)} | ${t.category}`).join("\n")||"Nenhuma."}

Portfólio (${portfolio.length} ativos):
${portfolio.map(a=>`${a.ticker} | ${a.type} | ${a.qty} cotas | PM: ${fmtBRL(a.avgPrice)} | PA: ${fmtBRL(a.currentPrice)} | Resultado: ${fmtBRL(a.qty*(a.currentPrice-a.avgPrice))}`).join("\n")||"Nenhum."}

Resumo: Receitas ${fmtBRL(totalInc)} | Despesas ${fmtBRL(totalExp)} | Saldo ${fmtBRL(balance)} | Patrimônio ${fmtBRL(portTotal)}

Responda em português, usando os dados reais. Para FIIs mencione DY e P/VP quando relevante. Compare renda fixa com CDI/Selic/IPCA.`;
    
    try {
      const history=[...chatHistory,{role:"user",content:userMsg}];
      const reply = await askGemini(history, system, geminiKey);
      setChat(prev=>[...prev,{role:"assistant",content:reply}]);
    } catch (e) { 
      setChat(prev=>[...prev,{role:"assistant",content:`Erro ao ligar à API do Gemini: ${e.message}`}]); 
    }
    setChatLoad(false);
  };

  const exportData = () => {
    const blob=new Blob([JSON.stringify({transactions,portfolio},null,2)],{type:"application/json"});
    const url=URL.createObjectURL(blob);
    const a=document.createElement("a"); a.href=url; a.download={`finagent-${username}-${today()}.json`; a.click();
  };

  if(dataLoading) return (
    <div style={{background:C.bg,minHeight:"100vh",display:"flex",alignItems:"center",justifyContent:"center",color:C.muted,fontFamily:"'Inter',sans-serif"}}>
      Carregando seus dados...
    </div>
  );

  return (
    <div style={{background:C.bg,minHeight:"100vh",color:C.text,fontFamily:"'Inter',sans-serif",fontSize:14}}>
      <style>{`@import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;700&display=swap');*{box-sizing:border-box}input:focus,select:focus{border-color:${C.accent}!important;box-shadow:0 0 0 2px ${C.accent}22}@keyframes pulse{0%,100%{opacity:1}50%{opacity:.4}}@keyframes fadein{from{opacity:0;transform:translateY(4px)}to{opacity:1;transform:none}}`}</style>

      {toast&&<div style={{position:"fixed",top:16,left:"50%",transform:"translateX(-50%)",background:C.accent,color:C.bg,padding:"8px 18px",borderRadius:20,fontSize:13,fontWeight:600,zIndex:999,animation:"fadein .2s ease",whiteSpace:"nowrap"}}>{toast}</div>}

      <div style={{background:C.surface,borderBottom:`1px solid ${C.border}`,padding:"12px 24px",display:"flex",alignItems:"center",justifyContent:"space-between",gap:12,flexWrap:"wrap"}}>
        <span style={{fontFamily:C.mono,fontSize:15,color:C.accent,fontWeight:700,letterSpacing:-0.5}}>◈ finAgent</span>
        <nav style={{display:"flex",gap:3}}>
          {[["dashboard","Dashboard"],["gastos","Gastos"],["portfolio","Portfólio"],["chat","Chat IA"]].map(([id,label])=>(
            <button key={id} onClick={()=>setTab(id)} style={{padding:"7px 15px",borderRadius:8,border:"none",cursor:"pointer",fontSize:13,fontWeight:500,
              background:tab===id?C.accent:"transparent",color:tab===id?C.bg:C.muted,
              boxShadow:tab===id?`0 0 14px ${C.accent}44`:"none",transition:"all .2s"}}>{label}</button>
          ))}
        </nav>
        <div style={{display:"flex",gap:8,alignItems:"center"}}>
          <span style={{fontSize:12,color:C.muted}}>👤 {username}</span>
          <button style={st.btn("secondary")} onClick={()=>fileRef.current.click()}>⬆ OFX/CSV</button>
          <button style={st.btn("secondary")} onClick={exportData}>⬇ Export</button>
          <button style={st.btn("secondary")} onClick={onLogout}>Sair</button>
          <input ref={fileRef} type="file" accept=".ofx,.ofc,.csv" style={{display:"none"}} onChange={handleFile}/>
        </div>
      </div>

      {fileError&&<div style={{background:"#f0525218",color:C.red,padding:"8px 24px",fontSize:12}}>{fileError}</div>}

      <div style={{maxWidth:1100,margin:"0 auto",padding:"24px 16px"}}>

        {tab==="dashboard"&&<>
          <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(175px,1fr))",gap:12,marginBottom:16}}>
            {[
              [C.green,"Receitas",fmtBRL(totalInc),null],
              [C.red,"Despesas",fmtBRL(totalExp),null],
              [balance>=0?C.accent:C.red,"Saldo",fmtBRL(balance),balance>=0?C.accent:C.red],
              [C.yellow,"Patrimônio",fmtBRL(portTotal),null],
              [portGain>=0?C.green:C.red,"Resultado portfólio",(portGain>=0?"+":"")+fmtBRL(portGain),portGain>=0?C.green:C.red],
            ].map(([border,label,value,vc],i)=>(
              <div key={i} style={st.kpi(border)}>
                <div style={st.kpiLabel}>{label}</div>
                <div style={{...st.kpiValue,color:vc||C.text}}>{value}</div>
              </div>
            ))}
          </div>
          <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:16}}>
            <div style={st.card}>
              <div style={st.sectionTitle}>Gastos por mês</div>
              {monthlyData.length?<MiniBar data={monthlyData} height={100}/>:
                <div style={{color:C.muted,fontSize:13,padding:"20px 0",textAlign:"center"}}>Importe transações para visualizar.</div>}
            </div>
            <div style={st.card}>
              <div style={st.sectionTitle}>Por categoria</div>
              {byCategory.length?(
                <div style={{display:"flex",alignItems:"center",gap:20}}>
                  <Donut segments={byCategory} size={110}/>
                  <div style={{flex:1}}>
                    {byCategory.slice(0,5).map(c=>(
                      <div key={c.label} style={{display:"flex",justifyContent:"space-between",marginBottom:6,fontSize:12}}>
                        <span style={{display:"flex",alignItems:"center",gap:6}}>
                          <span style={{width:7,height:7,borderRadius:"50%",background:c.color,display:"inline-block"}}/>
                          {c.label}
                        </span>
                        <span style={{fontFamily:C.mono,color:C.muted}}>{fmtBRL(c.value)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              ):<div style={{color:C.muted,fontSize:13,padding:"20px 0",textAlign:"center"}}>Sem despesas ainda.</div>}
            </div>
          </div>
          {transactions.length===0&&(
            <div style={{...st.card,textAlign:"center",padding:40,color:C.muted}}>
              <div style={{fontSize:32,marginBottom:12}}>📂</div>
              <div style={{fontSize:15,fontWeight:600,color:C.text,marginBottom:6}}>Nenhuma transação ainda</div>
              <div style={{fontSize:13}}>Clique em <strong style={{color:C.accent}}>⬆ OFX/CSV</strong> para importar o extrato do banco<br/>ou adicione manualmente na aba <strong style={{color:C.accent}}>Gastos</strong>.</div>
            </div>
          )}
        </>}

        {tab==="gastos"&&<>
          <div style={st.card}>
            <div style={st.sectionTitle}>Nova transação</div>
            <div style={st.row}>
              <div style={{flex:"0 0 120px"}}><label style={st.label}>Data</label>
                <input style={st.input} type="date" value={newTxn.date} onChange={e=>setNewTxn({...newTxn,date:e.target.value})}/></div>
              <div style={{flex:2}}><label style={st.label}>Descrição</label>
                <input style={st.input} placeholder="Ex: Supermercado" value={newTxn.description} onChange={e=>setNewTxn({...newTxn,description:e.target.value})}/></div>
              <div style={{flex:"0 0 120px"}}><label style={st.label}>Valor (R$)</label>
                <input style={st.input} type="number" placeholder="0,00" value={newTxn.amount} onChange={e=>setNewTxn({...newTxn,amount:e.target.value})}/></div>
              <div><label style={st.label}>Tipo</label>
                <select style={st.select} value={newTxn.type} onChange={e=>setNewTxn({...newTxn,type:e.target.value})}>
                  <option value="expense">Despesa</option><option value="income">Receita</option></select></div>
              <div><label style={st.label}>Categoria</label>
                <select style={st.select} value={newTxn.category} onChange={e=>setNewTxn({...newTxn,category:e.target.value})}>
                  {CATEGORIES.map(c=><option key={c}>{c}</option>)}</select></div>
              <button style={st.btn()} onClick={addTxn}>Adicionar</button>
            </div>
          </div>
          <div style={st.card}>
            <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:14,gap:10,flexWrap:"wrap"}}>
              <div style={st.sectionTitle}>Transações ({transactions.length})</div>
              <div style={{display:"flex",gap:8,alignItems:"center"}}>
                <input style={{...st.input,width:200}} placeholder="🔍 Filtrar..." value={txnFilter} onChange={e=>setTxnFilter(e.target.value)}/>
                {transactions.length>0&&<button style={st.btn("danger")} onClick={()=>{updateTxns(()=>[]);showToast("Transações removidas");}}>Limpar</button>}
              </div>
            </div>
            {filteredTxns.length===0?(
              <div style={{color:C.muted,textAlign:"center",padding:30}}>
                {transactions.length===0?"Nenhuma transação. Importe ou adicione acima.":"Nenhum resultado para o filtro."}
              </div>
            ):[...filteredTxns].reverse().slice(0,60).map(t=>(
              <div key={t.id} style={st.txnRow}>
                <div style={{display:"flex",gap:12,alignItems:"center",flexWrap:"wrap"}}>
                  <span style={{fontFamily:C.mono,fontSize:11,color:C.muted,minWidth:80}}>{t.date}</span>
                  <span>{t.description}</span>
                  <span style={st.tag(CAT_COLOR[t.category]||C.muted)}>{t.category}</span>
                </div>
                <div style={{display:"flex",gap:12,alignItems:"center"}}>
                  <span style={{fontFamily:C.mono,fontWeight:700,color:t.amount>=0?C.green:C.red}}>
                    {t.amount>=0?"+":""}{fmtBRL(t.amount)}</span>
                  <button onClick={()=>updateTxns(prev=>prev.filter(x=>x.id!==t.id))}
                    style={{background:"none",border:"none",color:C.muted,cursor:"pointer",fontSize:14}}>✕</button>
                </div>
              </div>
            ))}
          </div>
        </>}

        {tab==="portfolio"&&<>
          <div style={st.card}>
            <div style={st.sectionTitle}>Adicionar ativo</div>
            <div style={st.row}>
              <div style={{flex:"0 0 100px"}}><label style={st.label}>Ticker</label>
                <input style={st.input} placeholder="HGLG11" value={newAsset.ticker} onChange={e=>setNewAsset({...newAsset,ticker:e.target.value.toUpperCase()})}/></div>
              <div style={{flex:1}}><label style={st.label}>Nome</label>
                <input style={st.input} placeholder="Nome do ativo" value={newAsset.name} onChange={e=>setNewAsset({...newAsset,name:e.target.value})}/></div>
              <div><label style={st.label}>Tipo</label>
                <select style={st.select} value={newAsset.type} onChange={e=>setNewAsset({...newAsset,type:e.target.value})}>
                  {["FII","Ação","BDR","ETF","Renda Fixa","Crypto"].map(t=><option key={t}>{t}</option>)}</select></div>
              <div style={{flex:"0 0 90px"}}><label style={st.label}>Qtd</label>
                <input style={st.input} type="number" placeholder="100" value={newAsset.qty} onChange={e=>setNewAsset({...newAsset,qty:e.target.value})}/></div>
              <div style={{flex:"0 0 120px"}}><label style={st.label}>Preço médio</label>
                <input style={st.input} placeholder="95,50" value={newAsset.avgPrice} onChange={e=>setNewAsset({...newAsset,avgPrice:e.target.value})}/></div>
              <div style={{flex:"0 0 120px"}}><label style={st.label}>Preço atual</label>
                <input style={st.input} placeholder="102,00" value={newAsset.currentPrice} onChange={e=>setNewAsset({...newAsset,currentPrice:e.target.value})}/></div>
              <button style={st.btn()} onClick={addAsset}>Adicionar</button>
            </div>
          </div>
          {portfolio.length>0&&(
            <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(175px,1fr))",gap:12,marginBottom:16}}>
              {[
                [C.accent,"Patrimônio",fmtBRL(portTotal),null],
                [C.muted,"Custo total",fmtBRL(portCost),null],
                [portGain>=0?C.green:C.red,"Resultado",(portGain>=0?"+":"")+fmtBRL(portGain)+" ("+(portCost>0?((portGain/portCost)*100).toFixed(1):0)+"%)",portGain>=0?C.green:C.red],
              ].map(([border,label,value,vc],i)=>(
                <div key={i} style={st.kpi(border)}><div style={st.kpiLabel}>{label}</div>
                  <div style={{...st.kpiValue,color:vc||C.text,fontSize:18}}>{value}</div></div>
              ))}
            </div>
          )}
          <div style={st.card}>
            <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:14}}>
              <div style={st.sectionTitle}>Ativos ({portfolio.length})</div>
              {portfolio.length>0&&<button style={st.btn("danger")} onClick={()=>{updatePort(()=>[]);showToast("Portfólio limpo");}}>Limpar</button>}
            </div>
            {portfolio.length===0?(
              <div style={{color:C.muted,textAlign:"center",padding:30}}>Adicione seus FIIs, ações e outros ativos acima.</div>
            ):(
              <div style={{overflowX:"auto"}}>
                <table style={{width:"100%",borderCollapse:"collapse",fontSize:13}}>
                  <thead>
                    <tr style={{color:C.muted,fontSize:11,textTransform:"uppercase"}}>
                      {["Ticker","Nome","Tipo","Qtd","P. Médio","P. Atual","Posição","Resultado","Result. %",""].map(h=>(
                        <th key={h} style={{padding:"6px 8px",textAlign:"right",fontWeight:600,letterSpacing:.5,whiteSpace:"nowrap"}}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {portfolio.map(a=>{
                      const pos=a.qty*a.currentPrice,gain=a.qty*(a.currentPrice-a.avgPrice);
                      const pct=(a.currentPrice-a.avgPrice)/a.avgPrice*100;
                      return (
                        <tr key={a.id} style={{borderBottom:`1px solid ${C.border}`}}>
                          <td style={{padding:"10px 8px",fontFamily:C.mono,fontWeight:700,color:C.accent}}>{a.ticker}</td>
                          <td style={{padding:"10px 8px",color:C.muted,fontSize:12}}>{a.name}</td>
                          <td style={{padding:"10px 8px"}}><span style={st.tag(C.accent)}>{a.type}</span></td>
                          <td style={{padding:"10px 8px",fontFamily:C.mono,textAlign:"right"}}>{fmt(a.qty,0)}</td>
                          <td style={{padding:"10px 8px",fontFamily:C.mono,textAlign:"right"}}>{fmtBRL(a.avgPrice)}</td>
                          <td style={{padding:"10px 8px",fontFamily:C.mono,textAlign:"right"}}>{fmtBRL(a.currentPrice)}</td>
                          <td style={{padding:"10px 8px",fontFamily:C.mono,textAlign:"right",fontWeight:600}}>{fmtBRL(pos)}</td>
                          <td style={{padding:"10px 8px",fontFamily:C.mono,textAlign:"right",color:gain>=0?C.green:C.red,fontWeight:600}}>{gain>=0?"+":""}{fmtBRL(gain)}</td>
                          <td style={{padding:"10px 8px",fontFamily:C.mono,textAlign:"right",color:pct>=0?C.green:C.red}}>{pct>=0?"+":""}{pct.toFixed(1)}%</td>
                          <td style={{padding:"10px 8px",textAlign:"right"}}>
                            <button onClick={()=>updatePort(prev=>prev.filter(x=>x.id!==a.id))}
                              style={{background:"none",border:"none",color:C.muted,cursor:"pointer"}}>✕</button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>}

        {tab==="chat"&&(
          <div style={{display:"flex",flexDirection:"column",height:"72vh"}}>
            <div style={{...st.card, marginBottom: 10, padding: "12px 20px", display: "flex", alignItems: "center", gap: 12}}>
              <span style={{fontSize: 12, color: C.muted, whiteSpace: "nowrap"}}>GEMINI API KEY:</span>
              <input 
                type="password" 
                style={{...st.input, padding: "6px 10px"}} 
                placeholder="Cole aqui a sua chave AIzaSy..." 
                value={geminiKey}
                onChange={e => saveGeminiKey(e.target.value)}
              />
            </div>

            <div style={{...st.card,flex:1,overflowY:"auto",display:"flex",flexDirection:"column",gap:12,marginBottom:0,borderBottomLeftRadius:0,borderBottomRightRadius:0}}>
              {chatHistory.length===0&&(
                <div style={{color:C.muted,textAlign:"center",margin:"auto",padding:24}}>
                  <div style={{fontSize:30,marginBottom:10}}>🤖</div>
                  <div style={{fontWeight:600,color:C.text,marginBottom:6}}>Assistente Gemini Pronto</div>
                  <div style={{fontSize:13,marginBottom:16}}>Pergunte sobre gastos, portfólio ou estratégias de investimento.</div>
                  <div style={{display:"flex",gap:8,justifyContent:"center",flexWrap:"wrap"}}>
                    {["Qual categoria mais gasto?","Como está meu portfólio?","Dicas para reduzir gastos","Analise meus FIIs"].map(q=>(
                      <button key={q} onClick={()=>setChatInput(q)}
                        style={{padding:"6px 12px",borderRadius:20,border:`1px solid ${C.border}`,background:C.surface,color:C.text,cursor:"pointer",fontSize:12}}>{q}</button>
                    ))}
                  </div>
                </div>
              )}
              {chatHistory.map((m,i)=>(
                <div key={i} style={{display:"flex",flexDirection:"column"}}>
                  <div style={st.bubble(m.role)}>{m.content}</div>
                </div>
              ))}
              {chatLoading&&<div style={{...st.bubble("assistant"),color:C.muted}}><span style={{animation:"pulse 1s infinite"}}>◈ Analisando com Gemini...</span></div>}
              <div ref={chatEnd}/>
            </div>
            <div style={{display:"flex",gap:8,background:C.card,border:`1px solid ${C.border}`,borderTop:"none",borderBottomLeftRadius:12,borderBottomRightRadius:12,padding:12}}>
              <input style={{...st.input,flex:1}} placeholder={geminiKey ? "Pergunte sobre seus dados financeiros..." : "Introduza a sua API Key acima para ativar o chat..."} value={chatInput}
                disabled={!geminiKey}
                onChange={e=>setChatInput(e.target.value)} onKeyDown={e=>e.key==="Enter"&&sendChat()}/>
              <button style={st.btn()} onClick={sendChat} disabled={chatLoading || !geminiKey}>Enviar</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default function App() {
  const [user,setUser]=useState(null);
  if(!user) return <LoginScreen onLogin={setUser}/>;
  return <MainApp username={user} onLogout={()=>setUser(null)}/>;
}