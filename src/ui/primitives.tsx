import { forwardRef, useEffect, useId, useLayoutEffect, useRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode } from 'react';
import { X, LoaderCircle, Check, AlertCircle } from 'lucide-react';
import { continuousCornerPath } from './geometry';

export function Surface({children,className='',level='read',as:Tag='div'}:{children:ReactNode;className?:string;level?:'light'|'read'|'focus';as?:'div'|'section'|'header'|'nav'|'aside'}){
  const ref=useRef<HTMLElement|null>(null),[size,setSize]=useState({w:300,h:200});
  useLayoutEffect(()=>{const e=ref.current;if(!e)return;const update=()=>{const r=e.getBoundingClientRect();setSize({w:r.width,h:r.height});};update();const o=new ResizeObserver(update);o.observe(e);return()=>o.disconnect();},[]);
  const path=continuousCornerPath(size.w,size.h,className.includes('toolbar')?28:24);
  return <Tag ref={e=>{ref.current=e;}} className={`surface surface-${level} ${className}`}><div className="surface-material" style={{clipPath:`path('${path}')`}}/><svg className="surface-outline" width={size.w} height={size.h} aria-hidden="true"><path d={path}/></svg><div className="surface-content">{children}</div></Tag>;
}
export const Button=forwardRef<HTMLButtonElement,ButtonHTMLAttributes<HTMLButtonElement>&{variant?:'primary'|'secondary'|'quiet'|'danger';icon?:ReactNode;busy?:boolean}>(({children,variant='secondary',icon,busy,className='',...props},ref)=><button ref={ref} className={`button ${variant} ${className}`} {...props} disabled={props.disabled||busy}>{busy?<LoaderCircle size={16} className="spin"/>:icon}{children}</button>);
Button.displayName='Button';
export function IconButton({label,children,...props}:ButtonHTMLAttributes<HTMLButtonElement>&{label:string;children:ReactNode}){return <button {...props} type="button" className={`icon-button ${props.className??''}`} aria-label={label} title={label}>{children}</button>;}
export function Segmented<T extends string>({value,onChange,options,label}:{value:T;onChange:(v:T)=>void;options:Array<{value:T;label:ReactNode}>;label:string}){return <div className="segmented" role="group" aria-label={label}>{options.map(o=><button key={o.value} className={value===o.value?'active':''} aria-pressed={value===o.value} onClick={()=>onChange(o.value)}>{o.label}</button>)}</div>;}
export function Switch({label,checked,onChange,disabled=false}:{label:string;checked:boolean;onChange:(value:boolean)=>void;disabled?:boolean}){return <label className={`switch-row ${disabled?'disabled':''}`}><span>{label}</span><input type="checkbox" role="switch" checked={checked} disabled={disabled} onChange={e=>onChange(e.target.checked)}/><span className="switch-track" aria-hidden="true"/></label>;}
export function Checkbox({indeterminate=false,...props}:InputHTMLAttributes<HTMLInputElement>&{indeterminate?:boolean}){const ref=useRef<HTMLInputElement>(null);useEffect(()=>{if(ref.current)ref.current.indeterminate=indeterminate;},[indeterminate]);return <input {...props} ref={ref} className={`checkbox ${props.className??''}`} type="checkbox"/>;}
export function Field({label,hint,children}:{label:string;hint?:string;children:ReactNode}){return <label className="field"><span className="field-label">{label}</span>{children}{hint&&<small>{hint}</small>}</label>;}
export function Parameter({label,value,onChange,min,max,step=1,unit=''}:{label:string;value:number;onChange:(n:number)=>void;min:number;max:number;step?:number;unit?:string}){const id=useId();return <div className="parameter"><label htmlFor={id}>{label}<output>{Number(value.toFixed(2))}{unit}</output></label><input id={id} aria-label={label} type="range" min={min} max={max} step={step} value={value} onChange={e=>onChange(Number(e.target.value))}/></div>;}
export function Select<T extends string>({label,value,onChange,options}:{label:string;value:T;onChange:(v:T)=>void;options:Array<{value:T;label:string}>}){return <Field label={label}><select aria-label={label} value={value} onChange={e=>onChange(e.target.value as T)}>{options.map(o=><option key={o.value} value={o.value}>{o.label}</option>)}</select></Field>;}
export function Tooltip({text,children}:{text:string;children:ReactNode}){return <span className="tooltip-wrap" title={text}>{children}</span>;}
export function Badge({children,tone='neutral'}:{children:ReactNode;tone?:'neutral'|'success'|'warning'}){return <span className={`badge ${tone}`}>{children}</span>;}
export function TaskFeedback({stage,error,onCancel}:{stage?:string;error?:string;onCancel?:()=>void}){return <div className={`task-feedback ${error?'error':''}`} role={error?'alert':'status'}>{error?<AlertCircle size={16}/>:stage?<LoaderCircle size={16} className="spin"/>:<Check size={16}/>}<span>{error||stage||'已完成'}</span>{onCancel&&<Button variant="quiet" onClick={onCancel}>取消</Button>}</div>;}
export function Modal({title,children,onClose,wide=false}:{title:string;children:ReactNode;onClose:()=>void;wide?:boolean}){
  const ref=useRef<HTMLDivElement>(null),previous=useRef<Element|null>(null),closeRef=useRef(onClose);
  useLayoutEffect(()=>{closeRef.current=onClose;},[onClose]);
  useEffect(()=>{
    previous.current=document.activeElement;const root=ref.current;root?.focus();
    const fn=(e:KeyboardEvent)=>{
      if(!root||Array.from(document.querySelectorAll('[role="dialog"][aria-modal="true"]')).at(-1)!==root)return;
      if(e.key==='Escape'){e.preventDefault();closeRef.current();return;}
      if(e.key!=='Tab')return;
      const all=Array.from(root.querySelectorAll<HTMLElement>('button, input, select, textarea, a[href], summary, [contenteditable=true], [tabindex]'))
        .filter(n=>n.tabIndex>=0&&!n.matches(':disabled, input[type=hidden]')&&!n.closest('[inert], [hidden]')&&n.getClientRects().length>0&&getComputedStyle(n).visibility!=='hidden');
      const first=all[0],last=all[all.length-1],active=document.activeElement;
      if(!first){root.focus();e.preventDefault();return;}
      if(!all.includes(active as HTMLElement)||(e.shiftKey?active===first:active===last)){
        (e.shiftKey?last:first)?.focus();e.preventDefault();
      }
    };
    document.addEventListener('keydown',fn);
    return()=>{document.removeEventListener('keydown',fn);const old=previous.current as HTMLElement|null;if(old?.isConnected)old.focus?.();};
  },[]);
  return <div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)onClose();}}><div ref={ref} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} className={`modal ${wide?'wide':''}`}><div className="modal-header"><div><span className="eyebrow">TRAVEL STUDIO</span><h2>{title}</h2></div><IconButton label="关闭" onClick={onClose}><X size={20}/></IconButton></div>{children}</div></div>;
}
