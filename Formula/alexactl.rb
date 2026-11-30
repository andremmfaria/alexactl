# The url, version and sha256 below are placeholders. packaging/homebrew/update-formula.sh rewrites
# them for each release. The repository is private, so the asset is fetched through the GitHub API
# with a token read from HOMEBREW_GITHUB_API_TOKEN or GH_TOKEN (see docs/install.md).
require "download_strategy"

class GitHubPrivateReleaseAssetDownloadStrategy < CurlDownloadStrategy
  def _fetch(url:, resolved_url:, timeout:)
    token = ENV["HOMEBREW_GITHUB_API_TOKEN"].presence || ENV["GH_TOKEN"].presence
    if token.nil?
      raise CurlDownloadStrategyError,
            "set HOMEBREW_GITHUB_API_TOKEN to a token that can read the repository"
    end

    curl_download resolved_url,
                  "--header", "Authorization: Bearer #{token}",
                  "--header", "Accept: application/octet-stream",
                  to: temporary_path, timeout: timeout
  end
end

class Alexactl < Formula
  desc "Unofficial command-line control for an Amazon Alexa account"
  homepage "https://github.com/andremmfaria/alexactl"
  url "https://api.github.com/repos/andremmfaria/alexactl/releases/assets/811913866",
      using: GitHubPrivateReleaseAssetDownloadStrategy
  version "0.2.4"
  sha256 "16f7270dfb5234d060b6a68725e4f23ef9dede55196f05b95920f4082cd2184b"
  license "MIT"

  depends_on "node"

  def install
    system "npm", "install", *std_npm_args
    bin.install_symlink libexec.glob("bin/*")
  end

  test do
    assert_match version.to_s, shell_output("#{bin}/alexactl --version")
    # A key file keeps the test off the keyring. With no session, doctor reports one problem.
    ENV["ALEXACTL_CONFIG_DIR"] = (testpath/"config").to_s
    ENV["ALEXACTL_SESSION_KEY_FILE"] = (testpath/"key").to_s
    system bin/"alexactl", "session", "keygen", "--out", testpath/"key"
    output = shell_output("#{bin}/alexactl doctor 2>&1", 1)
    assert_match "[fail] session present", output
  end
end
