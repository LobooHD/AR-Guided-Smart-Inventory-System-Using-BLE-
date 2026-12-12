namespace GP.Core.Domain
{
    /// <summary>pending: sent, waiting for the assistant. checked: the assistant labelled it. reviewed: a technician wrote a note.</summary>
    public enum CheckState
    {
        Pending,
        Checked,
        Reviewed,
    }

    /// <summary>The assistant's label. None until it has looked.</summary>
    public enum CheckVerdict
    {
        None,
        Good,
        Attention,
        Unsure,
    }

    /// <summary>
    /// One maintenance check of one tool (the HoD's workflow, ADR 0010): a person's photo, the
    /// assistant's label, and a technician's note. The label never changes the tool's condition.
    /// Mirrors aiInspections in firebase/firestore.rules and the dashboard's checks-model.ts.
    /// </summary>
    public sealed class MaintenanceCheck
    {
        /// <summary>Same limit as firestore.rules: the photo sits inside the document.</summary>
        public const int MaxPhotoBytes = 700 * 1024;

        public MaintenanceCheck(string id, string equipmentId, CheckState state, CheckVerdict verdict, string aiSaw, string note, string reviewedByName)
        {
            Id = id;
            EquipmentId = equipmentId;
            State = state;
            Verdict = state == CheckState.Pending ? CheckVerdict.None : verdict;
            AiSaw = aiSaw ?? string.Empty;
            Note = note ?? string.Empty;
            ReviewedByName = reviewedByName ?? string.Empty;
        }

        public string Id { get; }
        public string EquipmentId { get; }
        public CheckState State { get; }
        public CheckVerdict Verdict { get; }
        public string AiSaw { get; }
        public string Note { get; }
        public string ReviewedByName { get; }

        /// <summary>The state as stored; anything unknown counts as pending (shown as still waiting).</summary>
        public static CheckState ParseState(string value) =>
            value == "checked" ? CheckState.Checked : value == "reviewed" ? CheckState.Reviewed : CheckState.Pending;

        public static CheckVerdict ParseVerdict(string value) =>
            value == "good" ? CheckVerdict.Good
            : value == "attention" ? CheckVerdict.Attention
            : value == "unsure" ? CheckVerdict.Unsure
            : CheckVerdict.None;
    }

    /// <summary>What the phone says about a check, in one place so it is tested and matches the dashboard.</summary>
    public static class CheckText
    {
        public static string Title(MaintenanceCheck check)
        {
            if (check == null || check.Verdict == CheckVerdict.None) return "Checking...";
            switch (check.Verdict)
            {
                case CheckVerdict.Good: return "Looks good";
                case CheckVerdict.Attention: return "Needs a look";
                default: return "Not sure";
            }
        }

        /// <summary>The badge colour class, the same ones the condition badges use.</summary>
        public static string BadgeClass(MaintenanceCheck check)
        {
            if (check == null) return string.Empty;
            switch (check.Verdict)
            {
                case CheckVerdict.Good: return "gp-badge--good";
                case CheckVerdict.Attention: return "gp-badge--damaged";
                case CheckVerdict.Unsure: return "gp-badge--issued";
                default: return string.Empty;
            }
        }

        public static string Explanation(MaintenanceCheck check)
        {
            if (check == null || check.Verdict == CheckVerdict.None)
                return "The assistant on the workshop PC compares your photo with a photo of the tool in good condition. If it is not running, a technician still sees your photo on the dashboard.";
            switch (check.Verdict)
            {
                case CheckVerdict.Good:
                    return "The assistant saw nothing different from the photo of the tool in good condition.";
                case CheckVerdict.Attention:
                    var saw = string.IsNullOrWhiteSpace(check.AiSaw) ? "something different from the photo of the tool in good condition" : check.AiSaw;
                    return $"The assistant saw: {saw}. A technician has been asked to look at it. Its description can be wrong in detail.";
                default:
                    var why = string.IsNullOrWhiteSpace(check.AiSaw) ? string.Empty : $" ({check.AiSaw})";
                    return $"The assistant could not decide{why}. A technician will look at your photo. If you can, take another with the whole tool in view.";
            }
        }
    }
}
