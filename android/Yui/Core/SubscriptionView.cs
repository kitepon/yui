namespace Yui.Core;

public enum SubscriptionKind { Unknown, ChildActive, ChildInactive, ParentPaid, ParentActive, ParentOffers }

public static class SubscriptionView
{
    /// <summary>What Settings shows for the subscription. An unknown role (or a 管理端末 whose home billing could not be read) never gets purchase buttons; an active home billing hides them on a 管理端末 too.</summary>
    public static SubscriptionKind Decide(string? role, Billing? billing, bool paidOnPlay) => role switch
    {
        "child" => billing is { Active: true } ? SubscriptionKind.ChildActive : SubscriptionKind.ChildInactive,
        "parent" when paidOnPlay => SubscriptionKind.ParentPaid,
        "parent" when billing is null => SubscriptionKind.Unknown,
        "parent" => billing.Active ? SubscriptionKind.ParentActive : SubscriptionKind.ParentOffers,
        _ => SubscriptionKind.Unknown,
    };
}
