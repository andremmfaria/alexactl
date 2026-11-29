; Inno Setup script for the unsigned per-user alexactl installer.
; Compile through packaging/windows/build-installer.sh, which passes the defines below.
;   AppVersion  package.json version
;   SourceDir   staged tree from packaging/desktop/bundle.sh (Windows path)
;   OutDir      output directory (Windows path)
;   Arch        win32-x64 (the only installer built so far)
#ifndef AppVersion
  #error AppVersion is not defined
#endif
#ifndef SourceDir
  #error SourceDir is not defined
#endif
#ifndef OutDir
  #define OutDir "."
#endif
#ifndef Arch
  #define Arch "win32-x64"
#endif

[Setup]
; Fixed AppId so upgrades replace the previous install. Never change it.
AppId={{6F0B3C1E-5A57-4C0E-9B6B-3D9E4C7A1F20}
AppName=alexactl
AppVersion={#AppVersion}
AppVerName=alexactl {#AppVersion}
AppPublisher=andremmfaria
AppPublisherURL=https://github.com/andremmfaria/alexactl
; Per-user install: no administrator prompt, {autopf} resolves to %LOCALAPPDATA%\Programs.
PrivilegesRequired=lowest
DefaultDirName={autopf}\alexactl
DisableProgramGroupPage=yes
DisableDirPage=auto
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
ChangesEnvironment=yes
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
OutputDir={#OutDir}
OutputBaseFilename=alexactl-{#AppVersion}-{#Arch}-setup
UninstallDisplayName=alexactl {#AppVersion}
SetupLogging=yes
LicenseFile={#SourceDir}\LICENSE

[Files]
Source: "{#SourceDir}\*"; DestDir: "{app}"; Flags: recursesubdirs createallsubdirs ignoreversion

; The config directory %LOCALAPPDATA%\alexactl, session.enc and the Credential Manager entry are
; never listed here, so uninstall leaves them alone.

[Code]
const
  EnvKey = 'Environment';

function BinDir: string;
begin
  Result := ExpandConstant('{app}\bin');
end;

function PathContains(const Path, Dir: string): Boolean;
begin
  Result := Pos(';' + Lowercase(Dir) + ';', ';' + Lowercase(Path) + ';') > 0;
end;

procedure AddToUserPath;
var
  Path: string;
begin
  if not RegQueryStringValue(HKCU, EnvKey, 'Path', Path) then
    Path := '';
  if PathContains(Path, BinDir) then
    Exit;
  if (Path <> '') and (Path[Length(Path)] <> ';') then
    Path := Path + ';';
  RegWriteExpandStringValue(HKCU, EnvKey, 'Path', Path + BinDir);
end;

procedure RemoveFromUserPath;
var
  Path, Needle: string;
  P: Integer;
begin
  if not RegQueryStringValue(HKCU, EnvKey, 'Path', Path) then
    Exit;
  Needle := ';' + Lowercase(BinDir) + ';';
  Path := ';' + Path + ';';
  P := Pos(Needle, Lowercase(Path));
  while P > 0 do
  begin
    Delete(Path, P, Length(Needle) - 1);
    P := Pos(Needle, Lowercase(Path));
  end;
  if (Length(Path) > 0) and (Path[1] = ';') then
    Delete(Path, 1, 1);
  if (Length(Path) > 0) and (Path[Length(Path)] = ';') then
    Delete(Path, Length(Path), 1);
  RegWriteExpandStringValue(HKCU, EnvKey, 'Path', Path);
end;

procedure CurStepChanged(CurStep: TSetupStep);
begin
  if CurStep = ssPostInstall then
    AddToUserPath;
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
begin
  if CurUninstallStep = usPostUninstall then
    RemoveFromUserPath;
end;
