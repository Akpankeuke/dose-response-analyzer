#!/bin/sh
# Usage: ./set-domain.sh https://your-real-domain.com
# Replaces the placeholder domain in every page (canonical links, Open Graph tags, JSON-LD), robots.txt and sitemap.xml.
[ -z "$1" ] && { echo "Usage: $0 https://your-domain.com"; exit 1; }
cd "$(dirname "$0")" || exit 1
D=$(echo "$1" | sed 's#/*$##')
sed -i "s#https://YOUR-DOMAIN.example#$D#g" *.html robots.txt sitemap.xml
echo "Domain set to $D"
