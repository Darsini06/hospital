import { Eye, FileText, Pencil, Trash2 } from "lucide-react";

interface IconButtonProps {
  title: string;
  disabled?: boolean;
  onClick: () => void;
}

export function IconInvoiceButton({ title, disabled, onClick }: IconButtonProps) {
  return (
    <button
      type="button"
      className="btn btn-outline btn-icon"
      disabled={disabled}
      onClick={onClick}
      title={title}
      aria-label={title}
    >
      <FileText size={14} />
    </button>
  );
}

export function IconViewButton({ title, disabled, onClick }: IconButtonProps) {
  return (
    <button
      type="button"
      className="btn btn-outline btn-icon"
      disabled={disabled}
      onClick={onClick}
      title={title}
      aria-label={title}
    >
      <Eye size={14} />
    </button>
  );
}

export function IconEditButton({ title, disabled, onClick }: IconButtonProps) {
  return (
    <button
      type="button"
      className="btn btn-outline btn-icon"
      disabled={disabled}
      onClick={onClick}
      title={title}
      aria-label={title}
    >
      <Pencil size={14} />
    </button>
  );
}

export function IconDeleteButton({ title, disabled, onClick }: IconButtonProps) {
  return (
    <button
      type="button"
      className="btn btn-outline btn-icon danger"
      disabled={disabled}
      onClick={onClick}
      title={title}
      aria-label={title}
    >
      <Trash2 size={14} />
    </button>
  );
}
