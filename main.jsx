import React, {useEffect, useMemo, useState} from 'react';
import {createRoot} from 'react-dom/client';
import './style.css';

const API = import.meta.env.VITE_API_URL || 'http://localhost:8000';
const categories = ['Зависимости','Цифровые','Питание','Режим','Финансы','Другое'];
const today = () => new Date().toLocaleDateString('en-CA');
const tg = window.Telegram?.WebApp;
const initData = tg?.initData || '';

function App(){
  const [habits,setHabits]=useState([]);
  const [summary,setSummary]=useState({habit_count:0,success_count:0,slip_count:0,events:[]});
  const [name,setName]=useState('Друг');
  const [title,setTitle]=useState('');
  const [category,setCategory]=useState('Зависимости');
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [tab,setTab]=useState('home');
  const [demo,setDemo]=useState(false);

  const headers = {'Content-Type':'application/json','X-Telegram-Init-Data':initData};
  async function request(path,opts={}){
    const r=await fetch(API+path,{...opts,headers:{...headers,...opts.headers}});
    const data=await r.json().catch(()=>({}));
    if(!r.ok) throw new Error(data.detail || 'Ошибка запроса');
    return data;
  }
  async function refresh(){
    if(!initData){setDemo(true);return;}
    try{
      const [h,s,m]=await Promise.all([request('/api/habits'),request('/api/summary'),request('/api/me')]);
      setHabits(h);setSummary(s);setName(m.first_name||'Друг');setError('');
    }catch(e){setError(e.message);}
  }
  useEffect(()=>{tg?.ready();tg?.expand();tg?.setHeaderColor?.('#101311');tg?.setBackgroundColor?.('#101311');refresh();},[]);
  const streak = useMemo(()=>{
    if(!summary.events?.length)return 0;
    const slips=new Set(summary.events.filter(e=>e.status==='slip').map(e=>e.event_date));
    let n=0,d=new Date();
    while(!slips.has(d.toLocaleDateString('en-CA')) && n<365){
      n++; d.setDate(d.getDate()-1);
    }
    return n;
  },[summary]);
  async function addHabit(e){
    e.preventDefault(); if(!title.trim())return;
    setBusy(true);setError('');
    try{await request('/api/habits',{method:'POST',body:JSON.stringify({title:title.trim(),category})});setTitle('');await refresh();}
    catch(e){setError(e.message);}finally{setBusy(false);}
  }
  async function mark(id,status){
    try{await request(`/api/habits/${id}/events`,{method:'POST',body:JSON.stringify({status,date:today()})});await refresh();}
    catch(e){setError(e.message);}
  }
  async function remove(id){
    if(!confirm('Убрать привычку из списка? История сохранится.'))return;
    try{await request(`/api/habits/${id}`,{method:'DELETE'});await refresh();}
    catch(e){setError(e.message);}
  }
  const demoHabits=[
    {id:1,title:'Курение',category:'Зависимости'},
    {id:2,title:'Бесконечный скроллинг',category:'Цифровые'},
    {id:3,title:'Сладкое',category:'Питание'}
  ];
  const shown=demo?demoHabits:habits;
  return <div className="app">
    <header><div className="brand"><div className="logo">✦</div><div><b>ЧИСТЫЙ СТАРТ</b><small>ТВОЙ ПУТЬ К КОНТРОЛЮ</small></div></div><div className="avatar">{name.slice(0,1).toUpperCase()}</div></header>
    {demo&&<div className="notice">Демо-режим интерфейса. Открой Mini App из Telegram после настройки сервера, чтобы сохранять данные.</div>}
    {error&&<div className="error">{error}</div>}
    <main>
      {tab==='home'&&<>
        <div className="welcome"><span className="eyebrow">ТВОЙ ПРОГРЕСС</span><h1>Привет, {name}.</h1><p>Маленькие решения каждый день меняют многое.</p></div>
        <section className="hero">
          <div className="hero-top"><span>ТЕКУЩАЯ СЕРИЯ</span><span className="live">● В ПРОЦЕССЕ</span></div>
          <div className="streak"><strong>{demo?'0':streak}</strong><span>дней</span></div>
          <div className="progress"><i style={{width:`${Math.min((demo?0:streak)/30*100,100)}%`}}/></div>
          <div className="hero-foot"><span>Каждый день — новый выбор</span><span>Цель: 30 дней</span></div>
        </section>
        <div className="section-title"><div><span className="eyebrow">МОЯ СИСТЕМА</span><h2>Мои привычки</h2></div><span className="count">{shown.length} АКТИВНЫХ</span></div>
        <div className="habit-list">{shown.map((h,i)=><article className="habit" key={h.id}><div className="habit-icon">{['◉','⌁','◇','◌'][i%4]}</div><div className="habit-info"><b>{h.title}</b><small>{h.category}</small></div>{!demo&&<button className="dots" onClick={()=>remove(h.id)}>···</button>}<div className="actions"><button className="ok" onClick={()=>!demo&&mark(h.id,'success')}>Удержался</button><button className="slip" onClick={()=>!demo&&mark(h.id,'slip')}>Срыв</button></div></article>)}</div>
        <section className="add-card"><div><span className="eyebrow">НОВАЯ ЦЕЛЬ</span><h3>Добавить привычку</h3></div><form onSubmit={addHabit}><input value={title} onChange={e=>setTitle(e.target.value)} placeholder="Например, не пить сладкую газировку"/><select value={category} onChange={e=>setCategory(e.target.value)}>{categories.map(c=><option key={c}>{c}</option>)}</select><button disabled={busy||demo}>{busy?'Добавляем…':'＋ Добавить привычку'}</button></form></section>
      </>}
      {tab==='stats'&&<><div className="welcome"><span className="eyebrow">АНАЛИТИКА</span><h1>Твой путь.</h1><p>Честный прогресс без осуждения.</p></div><div className="stats-grid"><div className="stat"><strong>{demo?'0':summary.success_count}</strong><span>Успешных дней</span></div><div className="stat"><strong>{demo?'0':summary.slip_count}</strong><span>Зафиксировано срывов</span></div><div className="stat"><strong>{shown.length}</strong><span>Активных привычек</span></div><div className="stat"><strong>{demo?'0':streak}</strong><span>Дней текущей серии</span></div></div><section className="add-card"><h3>Помни</h3><p>Срыв — не обнуление твоих усилий. Это информация о том, что стоит изменить в плане. Продолжай со следующего решения.</p></section></>}
      {tab==='settings'&&<><div className="welcome"><span className="eyebrow">ПРОФИЛЬ</span><h1>Настройки.</h1><p>Личное пространство и контроль данных.</p></div><section className="add-card"><h3>Приватность</h3><p>В этом MVP доступ к API ограничен одним Telegram ID, заданным владельцем сервера.</p><p className="muted">Уведомления, экспорт данных и резервное копирование добавим следующим этапом.</p></section></>}
    </main>
    <nav><button className={tab==='home'?'active':''} onClick={()=>setTab('home')}><span>⌂</span>Главная</button><button className={tab==='stats'?'active':''} onClick={()=>setTab('stats')}><span>▥</span>Статистика</button><button className={tab==='settings'?'active':''} onClick={()=>setTab('settings')}><span>⚙</span>Профиль</button></nav>
    <footer>ТВОЙ ТЕМП. ТВОИ ПРАВИЛА.</footer>
  </div>
}
createRoot(document.getElementById('root')).render(<App/>);