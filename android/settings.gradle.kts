pluginManagement {
    repositories {
        // Optional pre-seeded local repository (used on the build VM where
        // Java TCP egress is blocked and dependencies are fetched with curl
        // into a local Maven layout; see android/README.md).
        System.getenv("MERCUSUAR_LOCAL_MAVEN")?.let { localMaven ->
            maven { url = uri(localMaven) }
        }
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}
dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        System.getenv("MERCUSUAR_LOCAL_MAVEN")?.let { localMaven ->
            maven { url = uri(localMaven) }
        }
        google()
        mavenCentral()
    }
}
rootProject.name = "Mercusuar"
include(":app")
