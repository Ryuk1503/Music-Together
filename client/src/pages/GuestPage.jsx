import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import RoomListPage from './RoomListPage';
export default function GuestPage() {
 const navigate=useNavigate();
 const {state}=useLocation();
 const intent=state?.loginIntent;
 const dialog=useRef(null);
 const [mode,setMode]=useState('login');
 const [username,setUsername]=useState('');
 const [password,setPassword]=useState('');
 const [confirm,setConfirm]=useState('');
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 const {authenticate}=useAuth();
 useEffect(()=>{
  if(intent){
   setMode(intent==='register'?'register':'login');setPassword('');setConfirm('');setError('');
   if(!dialog.current.open)dialog.current.showModal();
  }else if(dialog.current.open)dialog.current.close();
 },[intent]);
 const openLogin=(loginIntent,roomId)=>navigate('/',{replace:true,state:{loginIntent,roomId}});
 const closeLogin=()=>{if(!busy)navigate('/',{replace:true});};
 const switchMode=event=>{
  event.preventDefault();
  if(busy)return;
  setMode(mode==='register'?'login':'register');setError('');setPassword('');setConfirm('');
 };
 async function submit(event){event.preventDefault();setError('');if(mode==='register'&&password!==confirm){setError('Hai mật khẩu chưa khớp.');return;}setBusy(true);try{await authenticate(mode,username.trim(),password);}catch(err){setError(err.response?.data?.error||'Không thể kết nối. Vui lòng thử lại.');}finally{setBusy(false);}}
 const input='mt-2 w-full rounded-lg border border-dark-400 bg-dark-600 px-4 py-2.5 text-white focus:outline-none focus:border-primary-400';
 return <>
  <RoomListPage onRequireLogin={openLogin} />
  <dialog ref={dialog} onCancel={event=>{event.preventDefault();closeLogin();}} aria-labelledby="guest-login-title" className="m-auto w-11/12 max-w-md rounded-2xl border border-dark-500 bg-dark-700 p-6 text-white backdrop:bg-black/60 backdrop:backdrop-blur-sm">
  <form onSubmit={submit}>
   <div className="mb-4 flex items-center justify-between gap-4">
    <h2 id="guest-login-title" className="text-xl font-semibold">Together Account</h2>
    <button type="button" aria-label="Đóng" onClick={closeLogin} disabled={busy} className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-dark-100 hover:bg-dark-600 hover:text-white"><X size={18} aria-hidden="true" /></button>
   </div>
   {error&&<p role="alert" className="mb-4 rounded-lg bg-red-500/10 p-3 text-sm text-red-400">{error}</p>}
   <label className="block text-sm text-dark-100">Tên hồ sơ<input className={input} autoComplete="username" required maxLength={30} value={username} onChange={e=>setUsername(e.target.value)}/></label>
   <label className="mt-4 block text-sm text-dark-100">Mật khẩu<input className={input} type="password" autoComplete={mode==='register'?'new-password':'current-password'} required value={password} onChange={e=>setPassword(e.target.value)}/></label>
   {mode==='register'&&<label className="mt-4 block text-sm text-dark-100">Nhập lại mật khẩu<input className={input} type="password" autoComplete="new-password" required value={confirm} onChange={e=>setConfirm(e.target.value)}/></label>}
   <button disabled={busy} className="mt-6 w-full rounded-lg bg-primary-600 py-2.5 font-medium text-white disabled:opacity-50">{busy?'Đang xử lý…':mode==='register'?'Tạo tài khoản':'Đăng nhập'}</button>
   <p className="mt-4 text-center text-sm"><a href={mode==='register'?'/login':'/register'} onClick={switchMode} aria-disabled={busy} className="text-primary-300 underline underline-offset-2 hover:text-white">{mode==='register'?'Đã có tài khoản, đăng nhập':'Chưa có tài khoản, đăng kí'}</a></p>
  </form>
  </dialog>
 </>;
}
