namespace Yui.Core;

/// <summary>The data export is written to the cache only to be shared; it holds the whole home, so it is deleted when sharing ends, on start, and whenever the device forgets its sign-in.</summary>
public static class ExportFile
{
	public static string PathIn(string cacheDir) => Path.Combine(cacheDir, "yui-export.json");

	public static void Delete(string cacheDir) => File.Delete(PathIn(cacheDir)); // File.Delete is a no-op when the file is absent
}
