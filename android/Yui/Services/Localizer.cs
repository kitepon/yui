using Android.Content;
using Yui.Core;
using Yui.Pages;

namespace Yui.Services;

/// <summary>Loads the catalog for this process from the OS languages (or the yui_locale test extra) out of the packaged assets.</summary>
public static class Localizer
{
	private static string? forced;

	/// <summary>True when the locale differs from the one already loaded.</summary>
	public static bool Load(Context context, Intent? intent = null)
	{
		forced = intent?.GetStringExtra("yui_locale") ?? forced;
		var list = context.Resources!.Configuration!.Locales;
		var locale = AppStrings.Resolve(Enumerable.Range(0, list.Size()).Select(i => list.Get(i)!.ToLanguageTag()), forced);
		var changed = locale != AppStrings.Locale;
		AppStrings.Use(locale, path => context.Assets!.Open(path));
		return changed;
	}

	/// <summary>Pages take their words when built, so a page that outlived a language change is rebuilt from the start.</summary>
	public static void Rebuild()
	{
		if (Application.Current?.Windows is [{ Page: not null } window, ..]) window.Page = new BootPage();
	}

	public static bool HasPage => Application.Current?.Windows is [{ Page: not null }, ..];
}
