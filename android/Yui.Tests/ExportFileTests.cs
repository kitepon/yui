using Xunit;
using Yui.Core;

public class ExportFileTests
{
    [Fact]
    public void DeleteRemovesTheExportAndToleratesItsAbsence()
    {
        var dir = Directory.CreateTempSubdirectory().FullName;
        try
        {
            File.WriteAllText(ExportFile.PathIn(dir), "{}");
            ExportFile.Delete(dir);
            Assert.False(File.Exists(ExportFile.PathIn(dir)));
            ExportFile.Delete(dir);
        }
        finally { Directory.Delete(dir, true); }
    }
}
