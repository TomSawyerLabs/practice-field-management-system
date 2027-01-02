#!/bin/sh
# The demo field's wiring, inside the container (its own network namespace,
# with nothing but loopback in it). pFMS has one cable, a trunk, as on a real
# field:
#
#   pFMS -- trunk0 == trunk1 -- the switch, in namespace `radio`
#                                 untagged: field control (10.0.100.x) and the
#                                   site: lap1-lap7, staff (192.168.1.x)
#                                 VLANs 10-60: rob1-rob6
set -e
mkdir -p /run/demo
ip link set lo up

# Docker mounts /proc/sys read-only, and pFMS turns on forwarding. Only this
# namespace's own network settings are made writable.
mkdir -p /run/proc
mount -t proc proc /run/proc
mount --bind /run/proc/sys/net /proc/sys/net

for ns in radio staff rob1 rob2 rob3 rob4 rob5 rob6 lap1 lap2 lap3 lap4 lap5 lap6 lap7; do
  ip netns add "$ns"
  ip -n "$ns" link set lo up
done

# This namespace's own name, for a browser on the pFMS computer.
ip netns attach pfms $$

ip link add trunk0 type veth peer name trunk1 netns radio
ip addr add 192.168.1.5/24 dev trunk0
ip link set trunk0 up
# What a default route would do on a real host: somewhere for mDNS to listen.
ip route add 224.0.0.0/4 dev trunk0
ip -n radio link add switch type bridge
ip -n radio link set trunk1 master switch up
ip -n radio addr add 10.0.100.2/24 dev switch
ip -n radio link set switch up

plug() { # namespace, address
  ip -n radio link add "p-$1" type veth peer name eth0 netns "$1"
  ip -n radio link set "p-$1" master switch up
  ip -n "$1" addr add "$2/24" dev eth0
  ip -n "$1" link set eth0 up
  # The static route a site router has; here each laptop has it itself.
  ip -n "$1" route add default via 192.168.1.5
}
plug staff 192.168.1.50
for n in 1 2 3 4 5 6 7; do plug "lap$n" "192.168.1.10$n"; done

for n in 1 2 3 4 5 6; do
  ip -n radio link add link trunk1 name "v$n" type vlan id "${n}0"
  ip -n radio link set "v$n" netns "rob$n"
  ip -n "rob$n" link set "v$n" name eth0
  ip -n "rob$n" link set eth0 up
done
