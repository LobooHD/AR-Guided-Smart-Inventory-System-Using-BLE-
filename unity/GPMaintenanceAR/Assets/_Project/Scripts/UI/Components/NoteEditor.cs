using System;
using GP.Core.Domain;
using UnityEngine.UIElements;

namespace GP.UI.Components
{
    /// <summary>
    /// The technician's "Add a note" card on a tool's page: the note, and how the tool is now
    /// (Working or Damaged, two buttons with the tool's present state picked). Saving a note that
    /// changes the state says so on the button and asks once more, because it changes who can
    /// borrow the tool; a plain note saves straight away.
    /// </summary>
    public sealed class NoteEditor
    {
        private readonly VisualElement _card, _confirm;
        private readonly TextField _message;
        private readonly Button _working, _damaged, _save, _confirmYes;
        private readonly Label _line, _confirmText;
        private readonly Action<EquipmentCondition, string> _onSave;
        private EquipmentCondition _current, _chosen;

        /// <param name="onSave">Called with the chosen state and the trimmed, non-empty note.</param>
        public NoteEditor(VisualElement screen, Action<EquipmentCondition, string> onSave)
        {
            _onSave = onSave;
            _card = screen.Q<VisualElement>("note-editor");
            _message = screen.Q<TextField>("note-message");
            _working = screen.Q<Button>("note-working");
            _damaged = screen.Q<Button>("note-damaged");
            _line = screen.Q<Label>("note-message-line");
            _save = screen.Q<Button>("note-save");
            _confirm = screen.Q<VisualElement>("note-confirm");
            _confirmText = screen.Q<Label>("note-confirm-text");
            _confirmYes = screen.Q<Button>("note-confirm-yes");

            _working.clicked += () => Choose(EquipmentCondition.Good);
            _damaged.clicked += () => Choose(EquipmentCondition.Damaged);
            _save.clicked += OnSave;
            _confirmYes.clicked += () =>
            {
                ShowConfirm(false);
                _onSave(_chosen, Text);
            };
            screen.Q<Button>("note-confirm-no").clicked += () => ShowConfirm(false);
        }

        /// <summary>The button that shows "Saving…" while a save runs.</summary>
        public Button SaveButton => _save;

        public void SetVisible(bool visible) => _card.EnableInClassList("gp-hidden", !visible);

        public void SetEnabled(bool enabled) => _card.SetEnabled(enabled);

        public void ClearText() => _message.value = string.Empty;

        /// <summary>The tool's state as it is now; also picks it, dropping any choice made before.</summary>
        public void SetCurrent(EquipmentCondition condition)
        {
            _current = condition;
            Choose(condition);
        }

        /// <summary>A line right above the save button: what is missing, what failed, or "Note saved."</summary>
        public void ShowMessage(string message, bool isError)
        {
            _line.text = message ?? string.Empty;
            _line.EnableInClassList("gp-notice--info", !isError);
            _line.EnableInClassList("gp-hidden", string.IsNullOrEmpty(message));
        }

        private string Text => _message.value?.Trim() ?? string.Empty;

        private void Choose(EquipmentCondition condition)
        {
            _chosen = condition;
            _working.EnableInClassList("gp-chip--selected", condition == EquipmentCondition.Good);
            _damaged.EnableInClassList("gp-chip--selected", condition == EquipmentCondition.Damaged);
            _save.text = _chosen == _current ? "Save note"
                : _chosen == EquipmentCondition.Damaged ? "Save and mark as damaged" : "Save and mark as working";
            ShowConfirm(false);
        }

        private void OnSave()
        {
            if (Text.Length == 0)
            {
                ShowMessage("Write a short note first.", true);
                _message.Focus();
                return;
            }
            ShowMessage(null, false);
            if (_chosen == _current)
            {
                _onSave(_chosen, Text);
                return;
            }

            var damaged = _chosen == EquipmentCondition.Damaged;
            _confirmText.text = damaged
                ? "Mark this tool as damaged? Nobody can borrow it until it's marked working again."
                : "Mark this tool as working? People can borrow it again.";
            _confirmYes.text = damaged ? "Yes, mark as damaged" : "Yes, mark as working";
            _confirmYes.EnableInClassList("gp-button--danger", damaged);
            ShowConfirm(true);
        }

        // The question takes the save button's place, so there is one thing to answer at a time.
        private void ShowConfirm(bool show)
        {
            _confirm.EnableInClassList("gp-hidden", !show);
            _save.EnableInClassList("gp-hidden", show);
        }
    }
}
