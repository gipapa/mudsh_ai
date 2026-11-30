Copyright (c) 2026 gipapa. The mudsh_ai application is licensed under
GPL-2.0-or-later. The full license is in LICENSE. Pages builds include
the corresponding application source at mudsh-source.tar.gz.

The Lantern Below's puzzle concepts draw on Jose E. Rodriguez Rios's
[CTF Challenges](https://github.com/joserico00/ctf-challenges) (MIT).
The dungeon text, generated fixtures, and validators are written for mudsh_ai.

The browser uses unkernel 0.3.0-261129-61519ce. Its JavaScript SDK is MIT
and its packaged Linux kernel is GPL-2.0-only. The demo includes the SDK
and kernel license notices and third-party credits as licenses/unkernel-*.
The kernel source, patches and build scripts are available at
https://github.com/pithings/unkernel/tree/v0.3.0-261129-61519ce.

The guest is built from Alpine Linux 3.23 using the recipe in
scripts/build-guest.sh and web-guest/. The demo publishes the installed
package versions, licenses and Alpine aports source links in
unkernel/packages.txt. Each guest package retains its original license.

Advanced sprite mode uses the Pi Agent Core, Pi AI and Pi Telemetry 0.84.4
packages under the MIT License. Their license is at licenses/pi.txt.
The published demo includes license texts for OpenAI's SDK, TypeBox,
ignore and partial-json under licenses/.

fflate 0.8.2 is used for gzip archive fixtures and compression utilities
under the MIT License. The web build includes its license at
licenses/fflate.txt. The local Docker image includes it at
/opt/mudsh/fflate-LICENSE.

The local MUD terminal uses node-pty 1.1.0 under the MIT License.
Its notice is in node_modules/node-pty/LICENSE.
