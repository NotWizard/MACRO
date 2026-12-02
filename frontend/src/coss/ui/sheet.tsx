// Source: coss.com/ui/r/sheet.json (MIT). Right-hand variant for research evidence.
// Original UTF-8 SHA-256: f1d3361a490c9d9a49a4289604aaf6995cb0b138728c3068ba94ee6c9337978a
// The registry Portal → Backdrop + Viewport → Popup composition retains Base UI's
// modal focus handling, dismiss and scroll locking. Native overflow replaces ScrollArea.
import { Dialog as SheetPrimitive } from '@base-ui/react/dialog'

export const Sheet = SheetPrimitive.Root
export const SheetClose = SheetPrimitive.Close
export const SheetTitle = SheetPrimitive.Title
export const SheetDescription = SheetPrimitive.Description

export function SheetPopup({ children, ...props }: SheetPrimitive.Popup.Props) {
  return <SheetPrimitive.Portal>
    <SheetPrimitive.Backdrop className="coss-sheet-backdrop" data-slot="sheet-backdrop" />
    <SheetPrimitive.Viewport className="coss-sheet-viewport" data-slot="sheet-viewport">
      <SheetPrimitive.Popup className="coss-sheet-popup" data-slot="sheet-popup" {...props}>{children}</SheetPrimitive.Popup>
    </SheetPrimitive.Viewport>
  </SheetPrimitive.Portal>
}
