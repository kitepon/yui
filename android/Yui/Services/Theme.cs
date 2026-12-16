namespace Yui.Services;

/// <summary>The calm dark/amber palette of hosted-apps.md (F2) and the few view builders every screen shares. The default Button style is the filled amber primary; the rest are made here.</summary>
public static class Theme
{
	public static readonly Color Bg = Color.FromArgb("#0F0E0C");
	public static readonly Color Surface = Color.FromArgb("#1C1A16");
	public static readonly Color SurfaceRaised = Color.FromArgb("#2A2721");
	public static readonly Color Fg = Color.FromArgb("#F2EFE9");
	public static readonly Color Muted = Color.FromArgb("#9E978B");
	public static readonly Color Accent = Color.FromArgb("#E5A94C");
	public static readonly Color OnAccent = Color.FromArgb("#1A1610");
	public static readonly Color Border = Color.FromArgb("#3D3830");
	/// <summary>Destructive text: about 8:1 on Bg and 7:1 on Surface (needs 4.5:1).</summary>
	public static readonly Color Danger = Color.FromArgb("#FF8F80");

	/// <summary>Filled amber call to action (the default Button style, named for readability).</summary>
	public static Button Primary(string text) => new() { Text = text };

	/// <summary>Bordered, transparent secondary call to action.</summary>
	public static Button Secondary(string text) => new() { Text = text, BackgroundColor = Colors.Transparent, TextColor = Accent, BorderColor = Accent, BorderWidth = 1.5 };

	/// <summary>Destructive action: bordered, red text (never on the amber fill).</summary>
	public static Button Destructive(string text) => new() { Text = text, BackgroundColor = Colors.Transparent, TextColor = Danger, BorderColor = Danger, BorderWidth = 1.5 };

	/// <summary>Subtle text link; opens the Yui site page <paramref name="path"/> (or an absolute URL).</summary>
	public static Button Link(string text, string pathOrUrl)
	{
		var b = new Button { Text = text, BackgroundColor = Colors.Transparent, TextColor = Muted, FontSize = 13, Padding = new Thickness(8, 4), MinimumHeightRequest = 44 };
		b.Clicked += async (_, _) => await Launcher.OpenAsync(pathOrUrl.StartsWith('/') ? Account.PublicOrigin + pathOrUrl : pathOrUrl);
		return b;
	}

	/// <summary>A persistent visible label above a field (F8): never only a placeholder.</summary>
	public static View Field(string label, View input) => new VerticalStackLayout { Spacing = 4, Children = { new Label { Text = label, FontSize = 13, TextColor = Muted }, input } };

	/// <summary>A rounded surface block.</summary>
	public static Border Card(View content) => new()
	{
		Content = content, Padding = 16, BackgroundColor = Surface, Stroke = Border, StrokeThickness = 1,
		StrokeShape = new Microsoft.Maui.Controls.Shapes.RoundRectangle { CornerRadius = 18 },
	};

	/// <summary>Turns off predictive text and spell check for tokens, IPs and join codes (F8).</summary>
	public static Entry Raw(Entry entry)
	{
		entry.IsTextPredictionEnabled = false;
		entry.IsSpellCheckEnabled = false;
		entry.Keyboard = Keyboard.Create(KeyboardFlags.None);
		return entry;
	}

	public static Editor Raw(Editor editor)
	{
		editor.IsTextPredictionEnabled = false;
		editor.IsSpellCheckEnabled = false;
		editor.Keyboard = Keyboard.Create(KeyboardFlags.None);
		return editor;
	}
}
