import { useRef, useState } from "react";
import { Archive, ArchiveRestore, Merge, Pencil, Plus } from "lucide-react";
import API from "../../services/api";
import { categoryGroups } from "../../utils/gameCategories";
import Button from "../ui/Button";
import Card from "../ui/Card";
import Dialog from "../ui/Dialog";
import Feedback from "../ui/Feedback";
import StatusBadge from "../ui/StatusBadge";
import ConfirmDialog from "../ui/ConfirmDialog";
import usePendingChanges from "../../hooks/usePendingChanges";
import { confirmDiscardChanges } from "../../services/pendingChanges";
import "../../styles/components/AdminGameModal.css";

export default function GameCategoryAdmin({ categories, games, readOnly, loading, error, onChanged }) {
  const [form, setForm] = useState(undefined);
  const [confirmation, setConfirmation] = useState(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState("");
  const locked = useRef(false);
  const available = categories.filter((item) => !item.archived);

  const archive = async () => {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    setActionError("");
    try {
      await API.patch(`/games/categories/${confirmation._id}`, { archived: !confirmation.archived });
      setConfirmation(null);
      await onChanged();
    } catch (failure) { setActionError(failure.response?.data?.error || "Kategorie konnte nicht gespeichert werden."); }
    finally { locked.current = false; setBusy(false); }
  };

  return <>
    <div className="admin-games-toolbar">
      <span className="admin-games-count">{categories.length} Kategorien</span>
      <Button leadingIcon={<Plus size={18} />} size="sm" disabled={readOnly || loading || Boolean(error)} onClick={() => setForm({})}>Neue Kategorie</Button>
    </div>
    {readOnly && <StatusBadge label="Live-Katalog · Schreibgeschützt" tone="neutral" />}
    {error && <Feedback message={error} onRetry={onChanged} />}
    {!categories.length && !error && !loading && <Card variant="muted"><p>Noch keine Kategorien vorhanden.</p></Card>}
    {categoryGroups.map((group) => {
      const items = categories.filter((category) => category.group === group.value);
      return items.length > 0 && <section className="game-category-admin-group" key={group.value}>
        <h2>{group.label}</h2>
        {items.map((category) => {
          const count = games.filter((game) => game.categoryIds?.includes(category._id)).length;
          return <Card className="game-category-admin-row" key={category._id} padding="sm">
            <div className="game-category-admin-copy"><strong>{category.name}</strong><span>{count} {count === 1 ? "Spiel" : "Spiele"}</span>{category.archived && <StatusBadge label="Archiviert" tone="neutral" />}</div>
            <div className="game-category-admin-actions">
              <Button iconOnly variant="secondary" size="sm" disabled={readOnly} aria-label={`${category.name} bearbeiten`} title="Bearbeiten" onClick={() => setForm(category)}><Pencil size={18} /></Button>
              <Button iconOnly variant="secondary" size="sm" disabled={readOnly || !available.some((item) => item._id !== category._id)} aria-label={`${category.name} zusammenführen`} title="Zusammenführen" onClick={() => setForm({ ...category, merge: true })}><Merge size={18} /></Button>
              <Button iconOnly variant="secondary" size="sm" disabled={readOnly} aria-label={`${category.name} ${category.archived ? "wiederherstellen" : "archivieren"}`} title={category.archived ? "Wiederherstellen" : "Archivieren"} onClick={() => { setActionError(""); setConfirmation(category); }}>{category.archived ? <ArchiveRestore size={18} /> : <Archive size={18} />}</Button>
            </div>
          </Card>;
        })}
      </section>;
    })}
    {form !== undefined && <CategoryForm category={form} available={available} onClose={() => setForm(undefined)} onSaved={async () => { await onChanged(); setForm(undefined); }} />}
    <ConfirmDialog open={Boolean(confirmation)} title={confirmation?.archived ? "Kategorie wiederherstellen?" : "Kategorie archivieren?"} confirmLabel={confirmation?.archived ? "Wiederherstellen" : "Archivieren"} busy={busy} onCancel={() => setConfirmation(null)} onConfirm={archive}>
      <p>{confirmation?.name} {confirmation?.archived ? "steht wieder zur Auswahl." : "bleibt bei bisherigen Spielen sichtbar."}</p>
      {actionError && <p role="alert">{actionError}</p>}
    </ConfirmDialog>
  </>;
}

function CategoryForm({ category, available, onClose, onSaved }) {
  const [name, setName] = useState(category.name || "");
  const [group, setGroup] = useState(category.group || "format");
  const [targetId, setTargetId] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const locked = useRef(false);
  const focusRef = useRef(null);
  const pendingKey = `game-category:${category._id || "new"}`;
  usePendingChanges(pendingKey, Boolean(targetId || name !== (category.name || "") || group !== (category.group || "format")), saving);
  const close = async () => { if (!locked.current && await confirmDiscardChanges(pendingKey)) onClose(); };

  const submit = async (event) => {
    event.preventDefault();
    if (locked.current) return;
    locked.current = true;
    setSaving(true);
    setError("");
    try {
      if (category.merge) await API.post(`/games/categories/${category._id}/merge`, { targetId });
      else if (category._id) await API.patch(`/games/categories/${category._id}`, { name: name.trim(), group });
      else await API.post("/games/categories", { name: name.trim(), group });
      await onSaved();
    } catch (failure) { setError(failure.response?.data?.error || "Die Kategorie konnte nicht gespeichert werden."); }
    finally { locked.current = false; setSaving(false); }
  };

  return <Dialog panel className="admin-game-modal" overlayClassName="admin-game-modal-overlay" aria-labelledby="category-form-title" onClose={close} busy={saving} initialFocusRef={focusRef}>
    <div className="admin-game-modal__header"><h2 id="category-form-title">{category.merge ? "Kategorien zusammenführen" : category._id ? "Kategorie bearbeiten" : "Neue Kategorie"}</h2></div>
    <form className="admin-game-modal__form" onSubmit={submit}>
      {category.merge ? <>
        <p>Alle Live- und Testspiele von «{category.name}» werden der Zielkategorie zugeordnet. Die bisherige Kategorie wird archiviert.</p>
        <label className="admin-game-modal__field"><span>Zielkategorie</span><select className="ui-input ui-input--compact" ref={focusRef} required disabled={saving} value={targetId} onChange={(event) => setTargetId(event.target.value)}><option value="">Auswählen</option>{available.filter((item) => item._id !== category._id).map((item) => <option key={item._id} value={item._id}>{item.name}</option>)}</select></label>
      </> : <>
        <label className="admin-game-modal__field"><span>Name</span><input className="ui-input ui-input--compact" ref={focusRef} required maxLength={80} disabled={saving} value={name} onChange={(event) => setName(event.target.value)} /></label>
        <label className="admin-game-modal__field"><span>Gruppe</span><select className="ui-input ui-input--compact" value={group} disabled={saving} onChange={(event) => setGroup(event.target.value)}>{categoryGroups.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}</select></label>
      </>}
      {error && <Feedback compact message={error} />}
      <div className="admin-game-modal__actions"><Button variant="secondary" disabled={saving} onClick={close}>Abbrechen</Button><Button type="submit" busy={saving}>{category.merge ? "Zusammenführen" : "Speichern"}</Button></div>
    </form>
  </Dialog>;
}
