pluginManagement {
  val nitro = java.util.Properties()
  val paths = file("../.nitro/android/paths.properties")
  val reader = paths.reader(Charsets.UTF_8)
  reader.use { nitro.load(it) }
  val cliDirectory = nitro.getProperty("cliDirectory")
  val pluginDirectory = File(cliDirectory, "android/gradle-plugin")
  includeBuild(pluginDirectory)
  repositories { google(); mavenCentral(); gradlePluginPortal() }
}
dependencyResolutionManagement {
  repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
  repositories { google(); mavenCentral() }
}
rootProject.name = "NitroWindExample"

// A fresh checkout or worktree has no local.properties, which is machine-specific and gitignored.
// Without ANDROID_HOME or ANDROID_SDK_ROOT, write one that points at the SDK's default install location.
val localProperties = file("local.properties")
val sdkFromEnvironment = System.getenv("ANDROID_HOME") ?: System.getenv("ANDROID_SDK_ROOT")
if (!localProperties.exists() && sdkFromEnvironment == null) {
  val home = System.getProperty("user.home")
  val defaults = listOfNotNull(
    "$home/Library/Android/sdk",
    "$home/Android/Sdk",
    System.getenv("LOCALAPPDATA")?.let { "$it/Android/Sdk" },
  )
  val sdk = defaults.map(::File).firstOrNull { it.isDirectory }
  if (sdk != null) {
    val properties = java.util.Properties()
    properties.setProperty("sdk.dir", sdk.absolutePath)
    localProperties.writer(Charsets.UTF_8).use { properties.store(it, "Written by settings.gradle.kts") }
  }
}

val nitro = java.util.Properties()
val paths = file("../.nitro/android/paths.properties")
val reader = paths.reader(Charsets.UTF_8)
reader.use { nitro.load(it) }
include(":app", ":runtime")
val runtimePath = nitro.getProperty("runtimeDirectory")
val runtimeDirectory = file(runtimePath)
project(":runtime").projectDir = runtimeDirectory
val configDirectory = nitro.getProperty("configDirectory")
gradle.beforeProject {
  extensions.extraProperties.set("nitroUIConfigDirectory", configDirectory)
}
