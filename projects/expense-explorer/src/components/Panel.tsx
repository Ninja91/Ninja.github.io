import { useEffect, useRef, type ReactNode } from 'react'

export function Panel({title, close, children}: {title:string, close:()=>void, children:ReactNode}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = ref.current!
    const trigger = document.activeElement
    el.showModal()
    return () => {
      el.close()
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus()
    }
  },[])
  return <dialog ref={ref} aria-labelledby="panel-title" onCancel={close}>
    <div className="line"><h2 id="panel-title">{title}</h2><button onClick={close}>Cancel</button></div>
    {children}
  </dialog>
}
