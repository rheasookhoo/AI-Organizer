"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { Slot } from "@radix-ui/react-slot";
import { cva } from "class-variance-authority";
import { clsx } from "clsx";
import { twMerge } from "tailwind-merge";
import { ArrowUpRight, Inbox, LoaderCircle, X } from "lucide-react";
import { Children, cloneElement, isValidElement, useId } from "react";

export const cn = (...inputs) => twMerge(clsx(inputs));

const buttonVariants = cva("button", {
  variants: {
    variant: { primary: "button-primary", outline: "button-outline", ghost: "button-ghost", danger: "button-danger", soft: "button-soft" },
    size: { default: "", sm: "button-small", icon: "button-icon" },
  },
  defaultVariants: { variant: "outline", size: "default" },
});

export function Button({ className, variant, size, asChild, busy = false, children, ...props }) {
  const classes = cn(buttonVariants({ variant, size }), className);
  if (asChild) return <Slot className={classes} {...props}>{children}</Slot>;
  return <button type="button" className={classes} {...props} {...(busy ? { disabled:true, "aria-busy":true } : {})}>
    {busy ? <LoaderCircle className="spin" size={16} /> : null}{Children.toArray(children)}
  </button>;
}

export function Modal({ open, onClose, title, description, children, wide = false }) {
  return <Dialog.Root open={open} onOpenChange={value => { if (!value) onClose(); }}>
    <Dialog.Portal>
      <Dialog.Overlay className="dialog-overlay" />
      <Dialog.Content className={cn("dialog-content", wide && "dialog-wide")} aria-describedby={description ? undefined : null}>
        <header className="dialog-head"><div><Dialog.Title>{title}</Dialog.Title>
          {description && <Dialog.Description>{description}</Dialog.Description>}</div>
          <Dialog.Close asChild><Button size="icon" variant="ghost" aria-label="Close"><X size={19} /></Button></Dialog.Close>
        </header>
        <div className="dialog-body">{children}</div>
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}

export function Field({ label, hint, children, wide }) {
  const fieldId = useId();
  const hintId = fieldId + "-hint";
  return <div className={cn("field", wide && "field-wide")}>
    <label htmlFor={fieldId}>{label}</label>
    {Children.map(children, child => isValidElement(child) && ["input","select","textarea"].includes(child.type)
      ? cloneElement(child,{id:fieldId, "aria-describedby":hint ? hintId : child.props["aria-describedby"]}) : child)}
    {hint && <small id={hintId}>{hint}</small>}
  </div>;
}

export function Badge({ children, tone = "neutral" }) {
  return <span className={"badge badge-" + tone}>{children}</span>;
}

export function Empty({ icon: Icon = Inbox, title, children, action }) {
  return <div className="empty">
    <span className="empty-icon"><Icon size={23} /></span>
    <strong>{title}</strong>{children && <p>{children}</p>}{action}
  </div>;
}

export function PageHead({ title, description, children }) {
  return <header className="page-head"><div><h1>{title}</h1>{description && <p>{description}</p>}</div>
    {children && <div className="page-actions">{children}</div>}
  </header>;
}

export function Panel({ title, subtitle, icon: Icon, action, children, className = "" }) {
  const headingId = useId();
  return <section className={cn("panel",className)} aria-labelledby={title ? headingId : undefined}>
    {title && <header className="panel-heading"><div className="panel-title">{Icon && <Icon size={17} />}<div><h2 id={headingId}>{title}</h2>{subtitle && <p>{subtitle}</p>}</div></div>{action}</header>}
    {Children.toArray(children)}
  </section>;
}

export function TextLink({ children, onClick, href }) {
  return <a className="text-link" href={href || "#"} onClick={onClick}>{children}<ArrowUpRight size={14} /></a>;
}
