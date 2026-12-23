"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { Slot } from "@radix-ui/react-slot";
import { Inbox, LoaderCircle, X } from "lucide-react";
import { Children, cloneElement, isValidElement, useId } from "react";

const sizes = { sm:"button-small",icon:"button-icon" };

export function Button({ variant = "outline", size, asChild, busy = false, children, ...props }) {
  const classes = ["button","button-" + variant,sizes[size]].filter(Boolean).join(" ");
  if (asChild) return <Slot className={classes} {...props}>{children}</Slot>;
  return <button type="button" className={classes} {...props} {...(busy ? { disabled:true, "aria-busy":true } : {})}>
    {busy ? <LoaderCircle className="spin" size={16} /> : null}{Children.toArray(children)}
  </button>;
}

export function Modal({ open, onClose, onOpen, trigger, title, footer, children }) {
  return <Dialog.Root open={open} onOpenChange={value => { if (value) onOpen?.(); else onClose(); }}>
    {trigger && <Dialog.Trigger asChild>{trigger}</Dialog.Trigger>}
    <Dialog.Portal>
      <Dialog.Overlay className="dialog-overlay" />
      <Dialog.Content className="dialog-content" aria-describedby={undefined}>
        <header className="dialog-head"><Dialog.Title>{title}</Dialog.Title>
          <Dialog.Close asChild><Button size="icon" variant="ghost" aria-label="Close"><X size={19} /></Button></Dialog.Close>
        </header>
        <div className="dialog-body">{children}</div>
        {footer && <div className="dialog-footer form-actions">{footer}</div>}
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}

export function Field({ label, children, wide }) {
  const fieldId = useId();
  return <div className={wide ? "field field-wide" : "field"}>
    <label htmlFor={fieldId}>{label}</label>
    {Children.map(children, child => isValidElement(child) && ["input","select","textarea"].includes(child.type)
      ? cloneElement(child,{id:fieldId}) : child)}
  </div>;
}

export function Badge({ children, tone = "neutral" }) {
  return <span className={"badge badge-" + tone}>{children}</span>;
}

export function RecordAttribution({ attribution }) {
  if (!attribution) return null;
  return <dl className="record-attribution" aria-label="Workspace record attribution">
    <div><dt>Author</dt><dd>{attribution.author}</dd></div>
    <div><dt>Owner</dt><dd>{attribution.owner}</dd></div>
  </dl>;
}

export function Empty({ icon: Icon = Inbox, title, children, action }) {
  return <div className="empty">
    <span className="empty-icon" aria-hidden="true"><Icon size={22} /></span>
    <strong>{title}</strong>{children && <p>{children}</p>}{action}
  </div>;
}

export function PageHead({ title, description, headingRef, children }) {
  return <header className="page-head">
    <div><h1 ref={headingRef} tabIndex={headingRef ? -1 : undefined}>{title}</h1>{description && <p>{description}</p>}</div>
    {children && <div className="page-actions">{children}</div>}
  </header>;
}
